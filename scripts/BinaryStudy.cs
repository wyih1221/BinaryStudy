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
        const string appId = "BinaryStudy.Desktop.Isolated";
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
            SetString(store, new PropertyKey(3), Path.Combine(Application.StartupPath, @"scripts\BinaryStudy-transparent.ico") + ",0");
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

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr window);

    private static void WatchWindow(Process browser, Icon icon, CancellationToken cancellation, Action onVisible)
    {
        // Chrome may replace its profile-specific taskbar ID during startup.
        IntPtr window;
        var startup = Stopwatch.StartNew();
        do
        {
            if (onVisible != null && cancellation.IsCancellationRequested) {
                if (!browser.HasExited) browser.Kill();
                return;
            }
            browser.Refresh();
            window = browser.MainWindowHandle;
            if (window != IntPtr.Zero && IsWindowVisible(window))
            {
                if (onVisible != null)
                {
                    onVisible();
                    onVisible = null;
                }
                try { SetTaskbarIdentity(window, icon); }
                catch (COMException error) { Trace.TraceWarning(error.Message); }
            }
            else if (onVisible != null && startup.Elapsed >= TimeSpan.FromMinutes(1))
            {
                // This process owns a new, private profile and has never shown a window.
                if (!browser.HasExited) browser.Kill();
                throw new TimeoutException("Chrome 已启动，但一分钟内未显示窗口，请重试。");
            }
        } while (!browser.WaitForExit(onVisible != null ? 100 : 2000));
        if (onVisible != null) throw new InvalidOperationException("Chrome 在显示窗口前退出。");
    }

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.Run(new StartupWindow());
    }

    internal static void OpenChrome(ushort port, CancellationToken cancellation, Action onVisible)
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
                try { WatchWindow(browser, icon, cancellation, onVisible); }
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
