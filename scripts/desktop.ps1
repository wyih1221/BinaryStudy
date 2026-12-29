param([ValidateSet('Chrome','Edge')][string]$Browser = 'Chrome')

$ErrorActionPreference = 'Stop'
$lock = [Threading.Mutex]::new($false, 'Local\BinaryStudyLauncher')
$locked = $false
try {
    $exe = if ($Browser -eq 'Chrome') {
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    } else {
        "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
    }
    if (!(Test-Path -LiteralPath $exe)) { throw "$Browser not found." }

    # Serialize simultaneous double-clicks until the first service set is ready.
    try { $locked = $lock.WaitOne(320000) }
    catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { throw 'BinaryStudy startup timed out.' }

    # Only the worker joins the kill-on-close job. The normal browser must
    # never inherit it, including when launching the first browser window.
    & "$PSHOME\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\dev.ps1" -Desktop 2>&1 |
        ForEach-Object {
            if ($locked -and "$_" -match '^BinaryStudyReady (http://localhost:[0-9]+)$') {
                Start-Process -FilePath $exe -ArgumentList $Matches[1]
                # Keep the old service owner alive through browser startup.
                $tabsUrl = "$($Matches[1])/__binarystudy/tabs"
                foreach ($attempt in 1..20) {
                    $state = Invoke-RestMethod $tabsUrl -TimeoutSec 2
                    if ($state.tabs -gt 0 -or $state.idleMs -lt 1000) { break }
                    Start-Sleep -Milliseconds 250
                }
                $lock.ReleaseMutex()
                $locked = $false
            }
        }
    if ($LASTEXITCODE -ne 0 -or $locked) { throw 'BinaryStudy startup failed.' }
} catch {
    Add-Type -AssemblyName System.Windows.Forms
    [Windows.Forms.MessageBox]::Show($_.Exception.Message, 'BinaryStudy') | Out-Null
    exit 1
} finally {
    if ($locked) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
