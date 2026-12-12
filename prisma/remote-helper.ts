/**
 * The part of SentinelOS remote control that runs on the PC, in the signed-in user's own session:
 * it shows a banner saying the screen is being shared and by whom, with a Stop sharing button,
 * sends the screen as JPEG frames to the console's relay over a pinned WebSocket, and applies the
 * technician's mouse and keyboard with SendInput. Compiled on the PC with Add-Type (C# 5, .NET
 * Framework 4.5+), so it needs nothing installed. Part of the signed "remote-control-session" script.
 */
import { RELAY_TUNNEL_CS } from "./relay-tunnel";

const HELPER_CS = String.raw`using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

public static class SentinelRemote
{
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);

    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr extra; }

    static volatile bool acked = true;
    static volatile string endReason;
    static readonly Regex Field = new Regex("\"(\\w+)\"\\s*:\\s*(\"[^\"]*\"|-?[0-9.eE+-]+|true|false)");
    static readonly ImageCodecInfo Jpeg = Array.Find(ImageCodecInfo.GetImageEncoders(), c => c.MimeType == "image/jpeg");

    /// <summary>Runs one session and returns a sentence saying how it ended. Connects straight to the
    /// console when it can, otherwise through the SentinelOS Relay; either way TLS is pinned to the console.</summary>
    public static string Run(string url, string relay, string token, string pin, string technician, int maxMinutes)
    {
        SetProcessDPIAware();
        var cts = new CancellationTokenSource(TimeSpan.FromMinutes(maxMinutes));
        string result = null;
        Form form = null;
        form = Banner(technician, () => { endReason = "The person at the PC stopped sharing their screen."; cts.Cancel(); try { form.Close(); } catch { } });
        var worker = new Thread(() =>
        {
            try { result = Session(url, relay, token, pin, cts.Token); }
            catch (Exception ex) { result = endReason ?? ("Error: " + Describe(ex)); }
            try { form.BeginInvoke((MethodInvoker)(() => form.Close())); } catch { }
        });
        worker.IsBackground = true;
        form.Shown += (s, e) => worker.Start();
        Application.Run(form);
        cts.Cancel();
        worker.Join(5000);
        return endReason ?? result ?? "The session ended.";
    }

    static string Describe(Exception ex)
    {
        while (ex.InnerException != null) ex = ex.InnerException;
        if (ex is OperationCanceledException) return "The session reached its time limit.";
        return ex.Message;
    }

    static Form Banner(string technician, Action stop)
    {
        var form = new Form
        {
            FormBorderStyle = FormBorderStyle.None,
            TopMost = true,
            ShowInTaskbar = false,
            StartPosition = FormStartPosition.Manual,
            BackColor = Color.FromArgb(20, 36, 63),
            Size = new Size(500, 44),
            Text = "SentinelOS remote control"
        };
        var area = Screen.PrimaryScreen.WorkingArea;
        form.Location = new Point(area.Left + (area.Width - form.Width) / 2, area.Top + 8);
        var label = new Label
        {
            Text = "Your screen is being shared with " + technician + " (IT support)",
            ForeColor = Color.White,
            AutoSize = false,
            TextAlign = ContentAlignment.MiddleLeft,
            Location = new Point(12, 0),
            Size = new Size(360, 44),
            Font = new Font("Segoe UI", 9f)
        };
        var button = new Button
        {
            Text = "Stop sharing",
            Location = new Point(380, 9),
            Size = new Size(108, 26),
            BackColor = Color.FromArgb(240, 164, 41),
            ForeColor = Color.FromArgb(20, 36, 63),
            FlatStyle = FlatStyle.Flat,
            Font = new Font("Segoe UI", 9f, FontStyle.Bold)
        };
        button.FlatAppearance.BorderSize = 0;
        button.Click += (s, e) => stop();
        form.Controls.Add(label);
        form.Controls.Add(button);
        return form;
    }

    static SentinelOS.WsStream Connect(string url, string relay, string token, string pin)
    {
        string[] auth = new[] { "Authorization: Bearer " + token };
        if (!string.IsNullOrEmpty(url))
        {
            var u = new Uri(url);
            string direct = "https://" + u.Host + ":" + u.Port;
            if (string.IsNullOrEmpty(relay) || SentinelOS.Tunnel.Reachable(direct, 2000))
            {
                try { return new SentinelOS.WsStream(SentinelOS.Tunnel.Direct(direct, pin, 15000, 0), u.Host + ":" + u.Port, u.AbsolutePath, auth); }
                catch { if (string.IsNullOrEmpty(relay)) throw; }
            }
        }
        if (string.IsNullOrEmpty(relay)) throw new IOException("This PC has no way to reach SentinelOS");
        return new SentinelOS.WsStream(SentinelOS.Tunnel.Open(relay, pin, 20000, 0), "sentinelos-console", "/remote/agent", auth);
    }

    static string Session(string url, string relay, string token, string pin, CancellationToken ct)
    {
        using (var ws = Connect(url, relay, token, pin))
        using (ct.Register(() => { try { ws.Dispose(); } catch { } }))
        {
            var screen = Screen.PrimaryScreen.Bounds;
            var open = true;
            Action<string> sendText = text =>
            {
                byte[] b = Encoding.UTF8.GetBytes(text);
                ws.SendFrame(1, b, 0, b.Length);
            };
            sendText("{\"t\":\"hello\",\"w\":" + screen.Width + ",\"h\":" + screen.Height + ",\"user\":" + Json(Environment.UserName) + "}");
            var reader = new Thread(() => { Receive(ws); open = false; });
            reader.IsBackground = true;
            reader.Start();
            byte[] last = null;
            bool lockedNoted = false;
            DateTime lastSent = DateTime.UtcNow;
            DateTime started = DateTime.UtcNow;
            try
            {
                while (!ct.IsCancellationRequested && open && endReason == null)
                {
                    // One frame in flight at a time, so a slow connection gets fewer frames, not a backlog.
                    if (!acked && (DateTime.UtcNow - lastSent).TotalSeconds < 10) { Thread.Sleep(15); continue; }
                    byte[] jpg;
                    try { jpg = Capture(screen); lockedNoted = false; }
                    catch (Win32Exception)
                    {
                        if (!lockedNoted) { sendText("{\"t\":\"note\",\"m\":\"The PC is locked or showing a secure screen. It will appear again when it's unlocked.\"}"); lockedNoted = true; }
                        Thread.Sleep(1000);
                        continue;
                    }
                    if (last == null || !Same(jpg, last) || (DateTime.UtcNow - lastSent).TotalSeconds > 5)
                    {
                        acked = false;
                        lastSent = DateTime.UtcNow;
                        ws.SendFrame(2, jpg, 0, jpg.Length);
                        last = jpg;
                    }
                    Thread.Sleep(80);
                }
            }
            catch (IOException) { if (!ct.IsCancellationRequested && endReason == null) throw; }
            catch (ObjectDisposedException) { if (!ct.IsCancellationRequested && endReason == null) throw; }
            int minutes = (int)Math.Max(1, Math.Round((DateTime.UtcNow - started).TotalMinutes));
            if (endReason != null) return endReason;
            if (ct.IsCancellationRequested) return "The session reached its time limit and ended.";
            return "The technician ended the session after " + minutes + " min.";
        }
    }

    static void Receive(SentinelOS.WsStream ws)
    {
        try
        {
            while (true)
            {
                byte[] m = ws.ReadMessage();
                if (m == null) return;
                if (m.Length > 16384) return;
                if (ws.LastOpcode == 1) Handle(Parse(Encoding.UTF8.GetString(m)));
            }
        }
        catch { }
    }

    static Dictionary<string, string> Parse(string json)
    {
        var d = new Dictionary<string, string>();
        foreach (Match m in Field.Matches(json)) d[m.Groups[1].Value] = m.Groups[2].Value.Trim('"');
        return d;
    }

    static double Num(Dictionary<string, string> d, string k)
    {
        string v;
        double x;
        return d.TryGetValue(k, out v) && double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out x) ? x : 0;
    }

    static bool Flag(Dictionary<string, string> d, string k)
    {
        string v;
        return d.TryGetValue(k, out v) && v == "true";
    }

    static void Handle(Dictionary<string, string> m)
    {
        string t;
        if (!m.TryGetValue("t", out t)) return;
        switch (t)
        {
            case "ack":
                acked = true;
                break;
            case "m":
                Mouse(0x0001 | 0x8000, Num(m, "x"), Num(m, "y"), 0);
                break;
            case "b":
                {
                    int b = (int)Num(m, "b");
                    bool down = Flag(m, "d");
                    uint f = b == 2 ? (down ? 0x0008u : 0x0010u) : b == 1 ? (down ? 0x0020u : 0x0040u) : (down ? 0x0002u : 0x0004u);
                    Mouse(f | 0x0001 | 0x8000, Num(m, "x"), Num(m, "y"), 0);
                    break;
                }
            case "w":
                Mouse(0x0800, 0, 0, (int)Math.Max(-1200, Math.Min(1200, Num(m, "d"))));
                break;
            case "k":
                {
                    int vk = (int)Num(m, "k");
                    if (vk > 0 && vk < 255) Key((ushort)vk, Flag(m, "d"));
                    break;
                }
        }
    }

    static void Mouse(uint flags, double x, double y, int data)
    {
        var i = new INPUT { type = 0 };
        i.u.mi.dx = (int)(Math.Max(0, Math.Min(1, x)) * 65535);
        i.u.mi.dy = (int)(Math.Max(0, Math.Min(1, y)) * 65535);
        i.u.mi.mouseData = unchecked((uint)data);
        i.u.mi.dwFlags = flags;
        SendInput(1, new[] { i }, Marshal.SizeOf(typeof(INPUT)));
    }

    static void Key(ushort vk, bool down)
    {
        bool extended = (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || vk == 0x6F || vk == 0x90;
        var i = new INPUT { type = 1 };
        i.u.ki.wVk = vk;
        i.u.ki.dwFlags = (down ? 0u : 0x0002u) | (extended ? 0x0001u : 0u);
        SendInput(1, new[] { i }, Marshal.SizeOf(typeof(INPUT)));
    }

    static byte[] Capture(Rectangle screen)
    {
        using (var full = new Bitmap(screen.Width, screen.Height, PixelFormat.Format24bppRgb))
        {
            using (var g = Graphics.FromImage(full)) g.CopyFromScreen(screen.Left, screen.Top, 0, 0, screen.Size, CopyPixelOperation.SourceCopy);
            int w = Math.Min(screen.Width, 1600);
            int h = (int)((long)screen.Height * w / screen.Width);
            Bitmap scaled = null;
            Bitmap img = full;
            if (w != screen.Width)
            {
                scaled = new Bitmap(w, h, PixelFormat.Format24bppRgb);
                using (var g2 = Graphics.FromImage(scaled))
                {
                    g2.InterpolationMode = InterpolationMode.HighQualityBilinear;
                    g2.DrawImage(full, 0, 0, w, h);
                }
                img = scaled;
            }
            try
            {
                using (var ms = new MemoryStream())
                {
                    var p = new EncoderParameters(1);
                    p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 60L);
                    img.Save(ms, Jpeg, p);
                    return ms.ToArray();
                }
            }
            finally
            {
                if (scaled != null) scaled.Dispose();
            }
        }
    }

    static bool Same(byte[] a, byte[] b)
    {
        if (a.Length != b.Length) return false;
        for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
        return true;
    }

    static string Json(string s)
    {
        return "\"" + (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
    }
}
`;

export const REMOTE_HELPER_CS = `${HELPER_CS}
${RELAY_TUNNEL_CS}`;
