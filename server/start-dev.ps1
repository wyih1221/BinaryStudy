$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $go = Get-Command go -ErrorAction Stop
    $port = 8082
    while (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
        $port++
    }
    $secret = Read-Host 'Enter the latest MySQL password for binarystudy_app' -AsSecureString
    $credential = [System.Net.NetworkCredential]::new('binarystudy_app', $secret)
    $env:MYSQL_DSN = "binarystudy_app:$($credential.Password)@tcp(127.0.0.1:3306)/binarystudy_dev?parseTime=true"
    $secret.Dispose()
    Remove-Variable secret, credential
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $env:JWT_SECRET = [Convert]::ToBase64String($bytes)
    $env:API_ADDR = "127.0.0.1:$port"
    Write-Host "Check MySQL at http://127.0.0.1:$port/api/ready"
    & $go.Source run ./cmd/api
} finally {
    Pop-Location
}
