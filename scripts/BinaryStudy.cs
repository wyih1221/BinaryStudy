using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal static class BinaryStudy
{
    [DllImport("user32.dll")]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr kind,
        IntPtr icon, uint flags, uint timeout, out IntPtr result);

    private static void SetWindowIcon(Process browser, Icon icon)
    {
        const uint WM_SETICON = 0x80;
        const uint SMTO_ABORTIFHUNG = 2;
        for (int attempt = 0; attempt < 150 && !browser.HasExited; attempt++)
        {
            browser.Refresh();
            var window = browser.MainWindowHandle;
            if (window != IntPtr.Zero)
            {
                IntPtr result;
                // Windows uses the small icon for the caption and the large one for Alt+Tab.
                SendMessageTimeout(window, WM_SETICON, IntPtr.Zero, icon.Handle, SMTO_ABORTIFHUNG, 1000, out result);
                SendMessageTimeout(window, WM_SETICON, new IntPtr(1), icon.Handle, SMTO_ABORTIFHUNG, 1000, out result);
                return;
            }
            Thread.Sleep(100);
        }
    }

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
            using (var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath))
            using (var browser = Process.Start(new ProcessStartInfo(chrome, options) { UseShellExecute = false }))
            {
                if (icon != null) SetWindowIcon(browser, icon);
                browser.WaitForExit();
            }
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
