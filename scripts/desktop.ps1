$ErrorActionPreference = 'Stop'
$lock = [Threading.Mutex]::new($false, 'Local\BinaryStudyLauncher')
$locked = $false
try {
    # Serialize simultaneous double-clicks until the first service set is ready.
    try { $locked = $lock.WaitOne(320000) }
    catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { throw 'BinaryStudy startup timed out.' }

    # Only the worker joins the kill-on-close job. The normal browser must
    # never inherit it, including when launching the first browser window.
    & "$PSHOME\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\dev.ps1" -Desktop 2>&1 |
        ForEach-Object {
            if ($locked -and "$_" -match '^BinaryStudyReady (http://localhost:[0-9]+)$') {
                Start-Process -FilePath "$PSScriptRoot\..\BinaryStudy.exe" -ArgumentList ([uri]$Matches[1]).Port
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
    $message = $_.Exception.Message
    if ($message -like '*Agent build mismatch*') {
        $message = '正在运行的 Agent 与本地代码版本不同。请先停止旧版 Agent，再双击 BinaryStudy。'
    }
    [Windows.Forms.MessageBox]::Show($message, 'BinaryStudy') | Out-Null
    exit 1
} finally {
    if ($locked) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
