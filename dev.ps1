param([switch]$ResetPassword)

$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'BinaryStudy'
$file = Join-Path $directory 'mysql-app.xml'
if ($ResetPassword -or !(Test-Path -LiteralPath $file)) {
    $secret = Read-Host 'MySQL password for binarystudy_app' -AsSecureString
    if (!$secret.Length) { throw 'Password required.' }
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
    $secret | Export-Clixml -LiteralPath $file
    $secret.Dispose()
}

$port = 8082
while (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
    $port++
}

$jobs = @()
try {
    $jobs += Start-Job -Name Agent -ArgumentList $PSScriptRoot -ScriptBlock {
        param($root)
        & "$root\agent\start-dev.ps1"
    }
    $jobs += Start-Job -Name API -ArgumentList $PSScriptRoot,$port,$file -ScriptBlock {
        param($root,$port,$file)
        & "$root\server\start-dev.ps1" -EnableAssistant -Port $port -Password (Import-Clixml -LiteralPath $file)
        if ($LASTEXITCODE) { throw "API exited with $LASTEXITCODE" }
    }
    $jobs += Start-Job -Name Web -ArgumentList $PSScriptRoot,$port -ScriptBlock {
        param($root,$port)
        Set-Location "$root\web" -ErrorAction Stop
        $env:VITE_USE_MOCK = 'false'
        $env:API_PROXY_TARGET = "http://127.0.0.1:$port"
        npm.cmd run dev
        if ($LASTEXITCODE) { throw "Vite exited with $LASTEXITCODE" }
    }
    Write-Host "http://localhost:5173 -> http://127.0.0.1:$port   Ctrl+C to stop"
    while ($true) {
        foreach ($job in $jobs) {
            Receive-Job $job -ErrorAction Continue 2>&1 | ForEach-Object {
                Write-Host "[$($job.Name)] $_"
            }
            if ($job.State -eq 'Failed') { throw "$($job.Name) failed" }
            if ($job.State -eq 'Completed' -and $job.Name -ne 'Agent') { return }
        }
        Start-Sleep -Milliseconds 250
    }
} finally {
    foreach ($job in $jobs) { Remove-Job $job -Force }
}
