$ErrorActionPreference = 'Stop'
function Invoke-AgentPython {
    # Windows PowerShell jobs turn even informational stderr into NativeCommandError.
    # Let the caller check the Python exit code instead.
    $ErrorActionPreference = 'Continue'
    & $python @args 2>&1 | ForEach-Object { $_.ToString() }
}

Push-Location $PSScriptRoot
try {
    $python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
    $running = $null
    # Windows PowerShell 5.1 resolves every catch type when the health probe fails.
    Add-Type -AssemblyName System.Net.Http
    try {
        $running = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/health' -TimeoutSec 2
    } catch [System.Net.WebException], [System.Net.Http.HttpRequestException], [System.OperationCanceledException] {
        # No healthy Agent answered. Continue with normal startup.
    }
    if ($running.status -eq 'ok') {
        if (-not (Test-Path -LiteralPath $python)) { throw 'Missing Agent environment. Stop the running Agent and run this script again.' }
        $expected = & $python -c "import main; main.verify_environment(); print(main.BUILD_ID)"
        if ($LASTEXITCODE -ne 0) { throw 'Could not check local Agent build.' }
        if ($running.protocolVersion -ne 7 -or $running.buildId -ne $expected) {
            throw "Agent build mismatch (running $($running.buildId), local $expected). Stop the Agent with Ctrl+C and run this script again."
        }
        Write-Host 'BinaryStudy Agent is already running at http://127.0.0.1:8000'
        return
    }
    if (-not (Test-Path -LiteralPath $python)) {
        py -3.11 -m venv .venv
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the Agent virtual environment.' }
    }
    Invoke-AgentPython -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the Agent dependencies.' }
    Invoke-AgentPython -m pip check
    if ($LASTEXITCODE -ne 0) { throw 'Agent dependency check failed.' }
    Invoke-AgentPython -c "import main; main.verify_environment()"
    if ($LASTEXITCODE -ne 0) { throw 'Agent environment differs from requirements.txt.' }
    $go = Get-Command go -ErrorAction Stop
    & {
        $ErrorActionPreference = 'Continue'
        & $go.Source run ../scripts/reload.go agent 2>&1 | ForEach-Object { $_.ToString() }
    }
    if ($LASTEXITCODE -ne 0) { throw 'The Agent service could not start.' }
} finally {
    Pop-Location
}
