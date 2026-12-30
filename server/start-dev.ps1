param([switch]$EnableAssistant, [int]$Port, [securestring]$Password)

$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $go = Get-Command go -ErrorAction Stop
    if (!$Port) {
        $port = 8082
        while (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
            $port++
        }
    }
    $secret = $Password
    if (!$secret) {
        $secret = Read-Host 'Enter the latest MySQL password for binarystudy_app' -AsSecureString
    }
    $credential = [System.Net.NetworkCredential]::new('binarystudy_app', $secret)
    $env:MYSQL_DSN = "binarystudy_app:$($credential.Password)@tcp(127.0.0.1:3306)/binarystudy_dev?parseTime=true"
    $secret.Dispose()
    Remove-Variable secret, credential
    Add-Type -AssemblyName System.Security
    $keyDirectory = Join-Path $env:LOCALAPPDATA 'BinaryStudy'
    $sessionPath = Join-Path $keyDirectory 'development-session.dpapi'
    $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
    if (-not (Test-Path -LiteralPath $sessionPath)) {
        New-Item -Path $keyDirectory -ItemType Directory -Force | Out-Null
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        $encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, $scope)
        $temp = Join-Path $keyDirectory ([IO.Path]::GetRandomFileName())
        try {
            [IO.File]::WriteAllBytes($temp, $encrypted)
            [IO.File]::Move($temp, $sessionPath)
        } catch [IO.IOException] {
            if (-not [IO.File]::Exists($sessionPath)) { throw }
        } finally {
            [IO.File]::Delete($temp)
        }
    }
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($sessionPath), $null, $scope)
    if ($bytes.Length -ne 32) { throw 'Invalid development session key.' }
    $env:JWT_SECRET = [Convert]::ToBase64String($bytes)
    if ($EnableAssistant) {
        if (-not $env:AI_KEY_ENCRYPTION_KEY) {
            $keyPath = Join-Path $keyDirectory 'development-ai-key'
            if (-not (Test-Path -LiteralPath $keyPath)) {
                $keyBytes = New-Object byte[] 32
                $keyRandom = [System.Security.Cryptography.RandomNumberGenerator]::Create()
                try { $keyRandom.GetBytes($keyBytes) } finally { $keyRandom.Dispose() }
                Set-Content -LiteralPath $keyPath -Value ([Convert]::ToBase64String($keyBytes)) -Encoding ascii
            }
            $env:AI_KEY_ENCRYPTION_KEY = (Get-Content -LiteralPath $keyPath -Raw).Trim()
        }
        $env:AGENT_ENABLED = 'true'
    }
    $env:API_ADDR = "127.0.0.1:$port"
    Write-Host "Check MySQL at http://127.0.0.1:$port/api/ready"
    # Windows PowerShell jobs treat Go's stderr audit logs as errors.
    # Keep the logs and let the launcher check the process exit code.
    & {
        $ErrorActionPreference = 'Continue'
        & $go.Source run ../scripts/reload.go api 2>&1 | ForEach-Object { $_.ToString() }
    }
} finally {
    Pop-Location
}
