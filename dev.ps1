param([switch]$ResetPassword, [switch]$Desktop)

$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'BinaryStudy'
$file = Join-Path $directory 'mysql-app.xml'
if ($ResetPassword -or !(Test-Path -LiteralPath $file)) {
    if ($Desktop) {
        $secret = (Get-Credential -UserName binarystudy_app -Message 'BinaryStudy MySQL password').Password
    } else {
        $secret = Read-Host 'MySQL password for binarystudy_app' -AsSecureString
    }
    if (!$secret.Length) { throw 'Password required.' }
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
    $secret | Export-Clixml -LiteralPath $file
    $secret.Dispose()
}

$reuseWeb = $false
$reuseApi = $false
$webPort = 5173
$port = 8082
if ($Desktop) {
    $existingAgent = (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue).OwningProcess
    . "$PSScriptRoot\desktop-session.ps1"
    $reuseWeb = Test-StudyWindowReady 'http://localhost:5173'
    $reuseApi = $reuseWeb -or (Test-StudyReady 'http://127.0.0.1:8082')
    if (!$reuseWeb) {
        while (Get-NetTCPConnection -State Listen -LocalPort $webPort -ErrorAction SilentlyContinue) {
            $webPort++
        }
    }
}
while (!$reuseApi -and (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)) {
    $port++
}

$jobs = @()
try {
    $jobs += Start-Job -Name Agent -ArgumentList $PSScriptRoot -ScriptBlock {
        param($root)
        & "$root\agent\start-dev.ps1"
    }
    if (!$reuseApi) {
        $jobs += Start-Job -Name API -ArgumentList $PSScriptRoot,$port,$file -ScriptBlock {
            param($root,$port,$file)
            & "$root\server\start-dev.ps1" -EnableAssistant -Port $port -Password (Import-Clixml -LiteralPath $file)
            if ($LASTEXITCODE) { throw "API exited with $LASTEXITCODE" }
        }
    }
    if (!$reuseWeb) {
        $jobs += Start-Job -Name Web -ArgumentList $PSScriptRoot,$port,$webPort -ScriptBlock {
            param($root,$port,$webPort)
            Set-Location "$root\web" -ErrorAction Stop
            $env:VITE_USE_MOCK = 'false'
            $env:API_PROXY_TARGET = "http://127.0.0.1:$port"
            npm.cmd run dev -- --port $webPort
            if ($LASTEXITCODE) { throw "Vite exited with $LASTEXITCODE" }
        }
    }
    $url = "http://localhost:$webPort"
    $deadline = (Get-Date).AddMinutes(5)
    Write-Host "$url -> http://127.0.0.1:$port   Ctrl+C to stop"
    while ($true) {
        foreach ($job in $jobs) {
            Receive-Job $job -ErrorAction Continue 2>&1 | ForEach-Object {
                Write-Host "[$($job.Name)] $_"
            }
            if ($job.State -eq 'Failed') {
                $reason = $job.ChildJobs[0].JobStateInfo.Reason.Message
                throw "$($job.Name) failed. $reason"
            }
            if ($job.State -eq 'Completed' -and $job.Name -ne 'Agent') { throw "$($job.Name) stopped" }
        }
        if ($Desktop) {
            if ((Get-Date) -gt $deadline) { throw 'Startup timed out.' }
            if (!$reuseApi -and (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) -and
                !(Test-StudyReady "http://127.0.0.1:$port")) {
                throw 'Database unavailable. Check MySQL and run .\dev.ps1 -ResetPassword in PowerShell to update the saved password.'
            }
            if ((Test-StudyWindowReady $url) -and (Invoke-RestMethod http://127.0.0.1:8000/health).buildId -and
                ($jobs[0].State -eq 'Completed' -or (Get-NetTCPConnection -LocalPort 8000 -State Listen).OwningProcess -notin $existingAgent)) {
                $profile = Join-Path $directory ("Chrome-" + [guid]::NewGuid())
                $browser = Start-Process 'C:\Program Files\Google\Chrome\Application\chrome.exe' -ArgumentList "--user-data-dir=`"$profile`" --no-first-run --no-default-browser-check --disable-background-mode --app=$url" -PassThru
                try {
                    while (!$browser.HasExited -and !$browser.MainWindowHandle) {
                        if ((Get-Date) -gt $deadline) { throw 'Chrome window timed out.' }
                        Start-Sleep -Milliseconds 250
                        $browser.Refresh()
                    }
                    while (!$browser.HasExited -and $browser.MainWindowHandle) {
                        Start-Sleep -Milliseconds 500
                        $browser.Refresh()
                    }
                } finally {
                    if (!$browser.HasExited) { $browser.WaitForExit(2000) | Out-Null }
                    Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue
                }
                return
            }
            Start-Sleep -Milliseconds 750
        }
        Start-Sleep -Milliseconds 250
    }
} finally {
    foreach ($job in $jobs) { Remove-Job $job -Force }
}
