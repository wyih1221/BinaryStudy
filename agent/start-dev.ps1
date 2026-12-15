$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $running = $null
    try {
        $running = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/health' -TimeoutSec 2
    } catch [System.Net.WebException], [System.Net.Http.HttpRequestException], [System.OperationCanceledException] {
        # No healthy Agent answered. Continue with normal startup.
    }
    if ($running.status -eq 'ok' -and $running.model -eq 'deepseek-flash') {
        if ($running.protocolVersion -ne 6) {
            throw 'An older BinaryStudy Agent is running on port 8000. Stop it in its PowerShell window (Ctrl+C), then run this script again.'
        }
        Write-Host 'BinaryStudy Agent is already running at http://127.0.0.1:8000'
        return
    }
    $python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $python)) {
        py -3.11 -m venv .venv
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the Agent virtual environment.' }
    }
    & $python -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the Agent dependencies.' }
    & $python -m uvicorn main:app --host 127.0.0.1 --port 8000
    if ($LASTEXITCODE -ne 0) { throw 'The Agent service could not start.' }
} finally {
    Pop-Location
}
