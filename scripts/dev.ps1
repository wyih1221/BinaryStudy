param([switch]$ResetPassword, [switch]$Desktop)

$ErrorActionPreference = 'Stop'
if ($Desktop) { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) }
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

$projectRoot = Split-Path -Parent $PSScriptRoot
$reuseWeb = $false
$reuseApi = $false
$webPort = 5173
$port = 8082
if ($Desktop) {
    Write-Output 'BinaryStudyProgress 15 检查已有服务'
    $existingAgent = (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue).OwningProcess
    . "$PSScriptRoot\desktop-session.ps1"
    $portFile = Join-Path $directory 'desktop-port'
    if (Test-Path -LiteralPath $portFile) {
        $savedPort = [int](Get-Content -LiteralPath $portFile -Raw)
        if (Test-StudyWeb "http://localhost:$savedPort") { $webPort = $savedPort }
    }
    $reuseWeb = Test-StudyWeb "http://localhost:$webPort"
    $reuseApi = ($reuseWeb -and (Test-StudyReady "http://localhost:$webPort")) -or (Test-StudyReady 'http://127.0.0.1:8082')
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
    $jobs += Start-Job -Name Agent -ArgumentList $projectRoot -ScriptBlock {
        param($root)
        & "$root\agent\start-dev.ps1"
    }
    if (!$reuseApi) {
        $jobs += Start-Job -Name API -ArgumentList $projectRoot,$port,$file -ScriptBlock {
            param($root,$port,$file)
            & "$root\server\start-dev.ps1" -EnableAssistant -Port $port -Password (Import-Clixml -LiteralPath $file)
            if ($LASTEXITCODE) { throw "API exited with $LASTEXITCODE" }
        }
    }
    if (!$reuseWeb) {
        $jobs += Start-Job -Name Web -ArgumentList $projectRoot,$port,$webPort -ScriptBlock {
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
    $opened = $false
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
            # A dismissed splash can leave a worker without a first browser connection.
            if (!$seenTab -and $env:BINARYSTUDY_LAUNCHER_PID -and
                !(Get-Process -Id $env:BINARYSTUDY_LAUNCHER_PID -ErrorAction SilentlyContinue)) {
                if (!$opened) { [Environment]::Exit(0) }
                $state = Invoke-RestMethod "$url/__binarystudy/tabs" -TimeoutSec 2
                if ($state.tabs -eq 0 -and $state.idleMs -eq 0) { [Environment]::Exit(0) }
            }
            if ($opened) {
                try {
                    $state = Invoke-RestMethod "$url/__binarystudy/tabs" -TimeoutSec 2
                    if ($state.tabs -gt 0 -or $state.idleMs -gt 0) { $seenTab = $true }
                    if ($state.tabs -eq 0 -and $state.idleMs -ge 30000 -and $seenTab) {
                        Stop-IdleStudySession $url
                    }
                } catch [System.Net.WebException] {
                    # A Vite restart or a suspended machine is not a tab close.
                }
                if (!$seenTab -and (Get-Date) -gt $deadline) { throw 'Browser did not connect to BinaryStudy.' }
                Start-Sleep -Milliseconds 500
                continue
            }
            if ((Get-Date) -gt $deadline) { throw 'Startup timed out.' }
            $webReady = Test-StudyWeb $url
            $proxyReady = $webReady -and (Test-StudyReady $url)
            $apiReady = $proxyReady -or (Test-StudyReady "http://127.0.0.1:$port")
            if (!$reuseApi -and !$apiReady -and (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) -and
                !(Test-StudyReady "http://127.0.0.1:$port")) {
                throw '数据库连接失败，请检查 MySQL 或运行 .\scripts\dev.ps1 -ResetPassword 更新密码。'
            }
            $agentReady = (Test-StudyAgent) -and
                ($jobs[0].State -eq 'Completed' -or (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue).OwningProcess -notin $existingAgent)
            $progress = 15
            $pending = @()
            if ($apiReady) { $progress += 20 } else { $pending += '后端和数据库' }
            if ($webReady) { $progress += 20 } else { $pending += '前端' }
            if ($agentReady) { $progress += 25 } else { $pending += 'AI Agent' }
            if ($pending.Count) {
                Write-Output "BinaryStudyProgress $progress 正在等待$($pending -join '、')"
            } else {
                Write-Output 'BinaryStudyProgress 80 检查前后端连接'
            }
            if ($proxyReady -and $agentReady) {
                Set-Content -LiteralPath $portFile -Value $webPort -Encoding ascii
                Write-Output "BinaryStudyReady $url"
                if ($reuseWeb -and $reuseApi -and $jobs[0].State -eq 'Completed') { return }
                $opened = $true
                $seenTab = $false
                $deadline = (Get-Date).AddMinutes(2)
            }
            Start-Sleep -Milliseconds 750
        }
        Start-Sleep -Milliseconds 250
    }
} finally {
    foreach ($job in $jobs) { Remove-Job $job -Force }
}
