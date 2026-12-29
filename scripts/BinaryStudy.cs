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

    // Windows Shell PKEY_AppUserModel properties, scoped to one HWND.
    [StructLayout(LayoutKind.Sequential)]
    private struct PropertyKey
    {
        public Guid Format;
        public uint Id;

        public PropertyKey(uint id)
        {
            Format = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
            Id = id;
        }
    }

    [StructLayout(LayoutKind.Explicit, Size = 24)]
    private struct PropVariant
    {
        [FieldOffset(0)] public ushort Type;
        [FieldOffset(8)] public IntPtr Data;
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore
    {
        void GetCount(out uint count);
        void GetAt(uint index, out PropertyKey key);
        void GetValue(ref PropertyKey key, out PropVariant value);
        void SetValue(ref PropertyKey key, ref PropVariant value);
        void Commit();
    }

    [DllImport("shell32.dll", PreserveSig = false)]
    private static extern void SHGetPropertyStoreForWindow(IntPtr window, ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);

    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PropVariant value);

    private static void SetString(IPropertyStore store, PropertyKey key, string text)
    {
        var value = new PropVariant { Type = 31, Data = Marshal.StringToCoTaskMemUni(text) };
        try { store.SetValue(ref key, ref value); }
        finally { Marshal.FreeCoTaskMem(value.Data); }
    }

    private static void SetTaskbarIdentity(IntPtr window, Icon icon)
    {
        const string appId = "BinaryStudy.Desktop.Test";
        const ushort VT_LPWSTR = 31;
        var iid = typeof(IPropertyStore).GUID;
        IPropertyStore store;
        SHGetPropertyStoreForWindow(window, ref iid, out store);
        try
        {
            var idKey = new PropertyKey(5);
            PropVariant current;
            store.GetValue(ref idKey, out current);
            try
            {
                if (current.Type == VT_LPWSTR && Marshal.PtrToStringUni(current.Data) == appId)
                    return;
            }
            finally { PropVariantClear(ref current); }

            // Set relaunch metadata before the ID triggers taskbar regrouping.
            SetString(store, new PropertyKey(2), "\"" + Application.ExecutablePath + "\"");
            SetString(store, new PropertyKey(3), Application.ExecutablePath + ",0");
            SetString(store, new PropertyKey(4), "BinaryStudy");
            SetString(store, idKey, appId);
            store.Commit();
        }
        finally { Marshal.ReleaseComObject(store); }

        if (icon == null) return;
        const uint WM_SETICON = 0x80;
        const uint SMTO_ABORTIFHUNG = 2;
        IntPtr result;
        SendMessageTimeout(window, WM_SETICON, IntPtr.Zero, icon.Handle, SMTO_ABORTIFHUNG, 1000, out result);
        SendMessageTimeout(window, WM_SETICON, new IntPtr(1), icon.Handle, SMTO_ABORTIFHUNG, 1000, out result);
    }

    private static void WatchWindow(Process browser, Icon icon)
    {
        // Chrome may replace its profile-specific taskbar ID during startup.
        IntPtr window;
        do
        {
            browser.Refresh();
            window = browser.MainWindowHandle;
            if (window != IntPtr.Zero)
            {
                try { SetTaskbarIdentity(window, icon); }
                catch (COMException error) { Trace.TraceWarning(error.Message); }
            }
        } while (!browser.WaitForExit(window == IntPtr.Zero ? 100 : 2000));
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
                try { WatchWindow(browser, icon); }
                finally { browser.WaitForExit(); }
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
