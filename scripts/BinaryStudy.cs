using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

internal static class BinaryStudy
{
    [DllImport("user32.dll")]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr kind,
        IntPtr icon, uint flags, uint timeout, out IntPtr result);

#if APP_MODE
    private const string AppId = "BinaryStudy.Desktop.App.Transparent";
    private const string DisplayName = "BinaryStudy App";
    private const string IconFile = @"scripts\BinaryStudy-app.ico";
    private const string WindowOption = "--app=";
#else
    private const string AppId = "BinaryStudy.Desktop.Isolated";
    private const string DisplayName = "BinaryStudy";
    private const string IconFile = @"scripts\BinaryStudy-transparent.ico";
    private const string WindowOption = "--new-window ";
#endif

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
                if (current.Type == VT_LPWSTR && Marshal.PtrToStringUni(current.Data) == AppId)
                    return;
            }
            finally { PropVariantClear(ref current); }

            // Set relaunch metadata before the ID triggers taskbar regrouping.
            SetString(store, new PropertyKey(2), "\"" + Application.ExecutablePath + "\"");
            SetString(store, new PropertyKey(3), Path.Combine(Application.StartupPath, IconFile) + ",0");
            SetString(store, new PropertyKey(4), DisplayName);
            SetString(store, idKey, AppId);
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

    private static void WatchWindow(Process browser, Icon icon)
    {
        // Chrome may replace its profile-specific taskbar ID during startup.
        IntPtr window;
        bool shown = false;
        var startup = Stopwatch.StartNew();
        do
        {
            browser.Refresh();
            window = browser.MainWindowHandle;
            if (window != IntPtr.Zero && IsWindowVisible(window))
            {
                shown = true;
                try { SetTaskbarIdentity(window, icon); }
                catch (COMException error) { Trace.TraceWarning(error.Message); }
            }
            else if (!shown && startup.Elapsed >= TimeSpan.FromMinutes(1))
            {
                // This process holds an exclusive profile lease and has never shown a window.
                if (!browser.HasExited) browser.Kill();
                throw new TimeoutException("Chrome 已启动，但一分钟内未显示窗口，请重试。");
            }
        } while (!browser.WaitForExit(!shown ? 100 : 2000));
        if (!shown) throw new InvalidOperationException("Chrome 在显示窗口前退出。");
    }

    [STAThread]
    private static void Main()
    {
        try
        {
            var start = new ProcessStartInfo("node.exe", @"scripts\startup.mjs") {
                WorkingDirectory = Application.StartupPath,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                StandardOutputEncoding = Encoding.UTF8
            };
            start.EnvironmentVariables["BINARYSTUDY_LAUNCHER_PID"] = Process.GetCurrentProcess().Id.ToString();
            using (var startup = Process.Start(start))
            {
                try
                {
                    var url = startup.StandardOutput.ReadLine();
                    if (url == null || !url.StartsWith("http://127.0.0.1:", StringComparison.Ordinal))
                        throw new InvalidOperationException("无法启动本地加载页，请检查 Node.js 和项目文件。");
                    OpenChrome(url);
                }
                finally { startup.StandardInput.Close(); }
            }
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, DisplayName, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static FileStream ReserveProfile(string root, out string profile)
    {
        // Both launchers compete for the same numbered slots. Only a sharing
        // violation means the slot is busy; other IO errors must surface.
        const int SharingViolation = unchecked((int)0x80070020);
        for (int slot = 1; ; slot++)
        {
            profile = Path.Combine(root, slot.ToString(System.Globalization.CultureInfo.InvariantCulture));
            Directory.CreateDirectory(profile);
            try
            {
                return File.Open(Path.Combine(profile, "launcher.lock"),
                    FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
            }
            catch (IOException error)
            {
                if (error.HResult != SharingViolation) throw;
            }
        }
    }

    private static void OpenChrome(string url)
    {
        var chrome = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            @"Google\Chrome\Application\chrome.exe");
        var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "BinaryStudy", "ChromeProfiles");
        string profile;
        using (ReserveProfile(root, out profile))
        {
            var options = "--user-data-dir=\"" + profile + "\" --no-first-run --no-default-browser-check " +
                "--disable-background-mode " + WindowOption + url;
            using (var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath))
            using (var browser = Process.Start(new ProcessStartInfo(chrome, options) { UseShellExecute = false }))
            {
                try { WatchWindow(browser, icon); }
                finally { browser.WaitForExit(); }
            }
        }
    }
}
