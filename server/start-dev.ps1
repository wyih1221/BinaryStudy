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
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $env:JWT_SECRET = [Convert]::ToBase64String($bytes)
    if ($EnableAssistant) {
        if (-not $env:AI_KEY_ENCRYPTION_KEY) {
            $keyDirectory = Join-Path $env:LOCALAPPDATA 'BinaryStudy'
            $keyPath = Join-Path $keyDirectory 'development-ai-key'
            if (-not (Test-Path -LiteralPath $keyPath)) {
                New-Item -Path $keyDirectory -ItemType Directory -Force | Out-Null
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
