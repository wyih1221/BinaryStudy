using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal sealed class StartupWindow : Form
{
    private static readonly Color Grape = Color.FromArgb(79, 70, 229);
    private readonly System.Windows.Forms.Timer animation = new System.Windows.Forms.Timer { Interval = 16 };
    private readonly Button retry = new Button();
    private readonly Button dismiss = new Button();
    private readonly Label status = new Label();
    private readonly Label percent = new Label();
    private readonly CancellationTokenSource cancellation = new CancellationTokenSource();
    private int target;
    private float displayed;

    public StartupWindow()
    {
        Text = "";
        ShowIcon = false;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(460, 280);
        DoubleBuffered = true;
        BackColor = Color.FromArgb(250, 250, 255);
        ForeColor = Color.FromArgb(32, 30, 65);
        Font = new Font("Microsoft YaHei UI", 10);
        // Keep the native frame so DWM draws antialiased corners and caption controls.
        MinimizeBox = MaximizeBox = true;
        var logo = new PictureBox {
            Bounds = new Rectangle(189, 30, 82, 82),
            SizeMode = PictureBoxSizeMode.Zoom,
            Image = Image.FromFile(Path.Combine(Application.StartupPath, @"web\public\brand-logo.png"))
        };
        Controls.Add(logo);
        Controls.Add(new Label {
            Text = "二进制书房", Bounds = new Rectangle(0, 110, 460, 42),
            TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Microsoft YaHei UI", 18, FontStyle.Bold)
        });
        percent.Bounds = new Rectangle(354, 186, 64, 28);
        percent.TextAlign = ContentAlignment.MiddleRight;
        percent.ForeColor = Grape;
        status.TextAlign = ContentAlignment.MiddleLeft;
        Controls.AddRange(new Control[] { status, percent, retry, dismiss });
        retry.Text = "重试";
        dismiss.Text = "关闭";
        retry.Bounds = new Rectangle(234, 231, 88, 34);
        dismiss.Bounds = new Rectangle(330, 231, 88, 34);
        retry.BackColor = Grape;
        retry.ForeColor = Color.White;
        foreach (var button in new[] { retry, dismiss })
        {
            button.FlatStyle = FlatStyle.Flat;
            button.FlatAppearance.BorderSize = 0;
            button.Visible = false;
            using (var border = RoundedBox(button.ClientRectangle, 10))
                button.Region = new Region(border);
        }
        foreach (Control control in Controls) control.Anchor = AnchorStyles.None;
        ResizeRedraw = true;
        retry.Click += delegate { StartLaunch(); };
        dismiss.Click += delegate { Close(); };
        Shown += delegate { StartLaunch(); };
        animation.Tick += delegate {
            if (displayed < target)
            {
                displayed = Math.Min(target, displayed + Math.Max(0.6f, (target - displayed) * 0.2f));
                percent.Text = (int)displayed + "%";
                Invalidate();
                if (displayed == 100) animation.Interval = 200;
            }
            else if (target == 100) Close();
        };
        FormClosed += delegate { animation.Dispose(); logo.Image.Dispose(); };
    }

    private static GraphicsPath RoundedBox(Rectangle bounds, int radius)
    {
        var path = new GraphicsPath();
        int d = radius * 2;
        path.AddArc(bounds.Left, bounds.Top, d, d, 180, 90);
        path.AddArc(bounds.Right - d, bounds.Top, d, d, 270, 90);
        path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
        path.AddArc(bounds.Left, bounds.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        if (!animation.Enabled) return;
        e.Graphics.TranslateTransform((ClientSize.Width - 460) / 2, (ClientSize.Height - 280) / 2);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using (var track = RoundedBox(new Rectangle(42, 224, 376, 10), 5))
        using (var background = new SolidBrush(Color.FromArgb(229, 228, 249)))
        using (var fill = new SolidBrush(Grape))
        {
            e.Graphics.FillPath(background, track);
            int width = (int)(376 * displayed / 100);
            if (width >= 2)
                using (var bar = RoundedBox(new Rectangle(42, 224, width, 10), Math.Min(5, width / 2)))
                    e.Graphics.FillPath(fill, bar);
        }
    }

    private void StartLaunch()
    {
        retry.Visible = dismiss.Visible = false;
        percent.Visible = true;
        percent.Text = "0%";
        status.Bounds = new Rectangle(ClientSize.Width / 2 - 188, ClientSize.Height / 2 + 46, 312, 28);
        status.Text = "正在准备启动…";
        target = 0;
        displayed = 0;
        animation.Interval = 16;
        animation.Start();
        Invalidate();
        new Thread(Launch) { IsBackground = true }.Start();
    }

    private void Report(int progress, string message)
    {
        Invoke(new Action(delegate {
            target = progress;
            displayed = Math.Min(displayed, target);
            percent.Text = (int)displayed + "%";
            status.Text = message;
        }));
    }

    private void Launch()
    {
        bool visible = false;
        try
        {
            ushort port = StartServices();
            Report(95, "正在打开 Chrome…");
            // Finish profile cleanup even if the user closes during Chrome startup.
            Thread.CurrentThread.IsBackground = false;
            cancellation.Token.ThrowIfCancellationRequested();
            BinaryStudy.OpenChrome(port, cancellation.Token, delegate {
                Report(100, "启动完成");
                visible = true;
            });
        }
        catch (Exception error)
        {
            if (cancellation.IsCancellationRequested) return;
            if (visible)
            {
                MessageBox.Show(error.Message, "BinaryStudy", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            Invoke(new Action(delegate {
                animation.Stop();
                status.Bounds = new Rectangle(ClientSize.Width / 2 - 200, ClientSize.Height / 2 + 26, 400, 62);
                status.Text = error.Message;
                percent.Visible = false;
                retry.Visible = dismiss.Visible = true;
                Invalidate();
            }));
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason == CloseReason.UserClosing && animation.Enabled && target != 100)
            cancellation.Cancel();
        base.OnFormClosing(e);
    }

    private ushort StartServices()
    {
        var powershell = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
        var start = new ProcessStartInfo(powershell, @"-NoProfile -ExecutionPolicy Bypass -File scripts\desktop.ps1") {
            WorkingDirectory = Application.StartupPath,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            StandardOutputEncoding = Encoding.UTF8
        };
        start.EnvironmentVariables["BINARYSTUDY_LAUNCHER_PID"] = Process.GetCurrentProcess().Id.ToString();
        using (var worker = Process.Start(start))
        {
            string line;
            while ((line = worker.StandardOutput.ReadLine()) != null)
            {
                var parts = line.Split(new[] { ' ' }, 3);
                if (parts[0] == "BinaryStudyProgress" && parts.Length == 3)
                    Report(int.Parse(parts[1]), parts[2]);
                if (parts[0] == "BinaryStudyPort")
                    return ushort.Parse(parts[1]);
                if (line.StartsWith("BinaryStudyError "))
                    throw new InvalidOperationException(line.Substring("BinaryStudyError ".Length));
            }
        }
        throw new InvalidOperationException("启动程序提前退出，请检查项目目录和 PowerShell 环境。");
    }
}
