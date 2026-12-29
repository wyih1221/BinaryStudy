using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;

internal static class BinaryStudy
{
    private static void Main(string[] args)
    {
        try
        {
            if (args.Length == 0)
            {
                var root = AppDomain.CurrentDomain.BaseDirectory;
                var powershell = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
                Process.Start(new ProcessStartInfo(powershell,
                    @"-NoProfile -ExecutionPolicy Bypass -File scripts\desktop.ps1")
                {
                    WorkingDirectory = root,
                    UseShellExecute = false,
                    CreateNoWindow = true
                });
                return;
            }

            // The service owner can outlive this window, or exit before it.
            // Each window therefore has its own independent profile cleanup.
            ushort port;
            if (args.Length == 1 && ushort.TryParse(args[0], out port) && port > 0)
                OpenChrome(port);
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "BinaryStudy", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static void OpenChrome(ushort port)
    {
        var chrome = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            @"Google\Chrome\Application\chrome.exe");
        var profile = Path.Combine(Path.GetTempPath(), "BinaryStudy-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(profile);
        try
        {
            var options = "--user-data-dir=\"" + profile + "\" --no-first-run --no-default-browser-check " +
                "--disable-background-mode --new-window http://localhost:" + port + "/";
            using (var browser = Process.Start(new ProcessStartInfo(chrome, options) { UseShellExecute = false }))
                browser.WaitForExit();
        }
        finally
        {
            // Chrome helpers can hold file handles briefly after the window closes.
            for (int attempt = 0; Directory.Exists(profile); attempt++)
            {
                try { Directory.Delete(profile, true); }
                catch (IOException) { if (attempt >= 20) throw; }
                catch (UnauthorizedAccessException) { if (attempt >= 20) throw; }
                if (Directory.Exists(profile)) Thread.Sleep(500);
            }
        }
    }
}
