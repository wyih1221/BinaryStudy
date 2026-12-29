# Run only in the dedicated shortcut process. Windows closes the job on exit.
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class StudySession {
    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr a, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, IntPtr data, int size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    public static void Attach() {
        var job = CreateJobObject(IntPtr.Zero, null);
        int size = IntPtr.Size == 8 ? 144 : 112;
        var data = Marshal.AllocHGlobal(size);
        try {
            Marshal.Copy(new byte[size], 0, data, size);
            Marshal.WriteInt32(data, 16, 0x2000);
            if (!SetInformationJobObject(job, 9, data, size) ||
                !AssignProcessToJobObject(job, System.Diagnostics.Process.GetCurrentProcess().Handle))
                throw new Exception("Cannot isolate service processes.");
        } finally { Marshal.FreeHGlobal(data); }
    }
}
"@
[StudySession]::Attach()

function Stop-IdleStudySession($url) {
    # A second shortcut may be opening a tab just before the deadline.
    $lock = [Threading.Mutex]::new($false, 'Local\BinaryStudyLauncher')
    $locked = $false
    try {
        try { $locked = $lock.WaitOne(0) }
        catch [Threading.AbandonedMutexException] { $locked = $true }
        if (!$locked) { return }
        $state = Invoke-RestMethod "$url/__binarystudy/tabs" -TimeoutSec 2
        if ($state.tabs -eq 0 -and $state.idleMs -ge 30000) {
            # Closing the worker's Windows job stops only the services it spawned.
            [Environment]::Exit(0)
        }
    } finally {
        if ($locked) { $lock.ReleaseMutex() }
        $lock.Dispose()
    }
}

function Test-StudyReady($url) {
    try {
        return (Invoke-RestMethod "$url/api/ready" -TimeoutSec 2).data.status -eq 'ready'
    } catch { return $false }
}

function Test-StudyWeb($url) {
    try {
        $state = Invoke-RestMethod "$url/__binarystudy/tabs" -TimeoutSec 2
        $page = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 2
        return $null -ne $state.tabs -and
            ([Text.Encoding]::UTF8.GetString($page.RawContentStream.ToArray())).Contains('<title>二进制书房</title>')
    } catch { return $false }
}

function Test-StudyWindowReady($url) {
    try {
        $health = Invoke-RestMethod http://127.0.0.1:8000/health -TimeoutSec 2
        return $health.status -eq 'ok' -and $health.protocolVersion -eq 7 -and
            $health.buildId -and (Test-StudyWeb $url) -and (Test-StudyReady $url)
    } catch { return $false }
}

