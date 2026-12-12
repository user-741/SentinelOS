import { RELAY_TUNNEL_CS } from "./relay-tunnel";

/**
 * The PC side of Remote Desktop through SentinelOS. Connects out to the console (directly, or through
 * the SentinelOS Relay), TLS pinned to the console, and passes bytes to this PC's own Remote Desktop
 * service on 127.0.0.1 and nothing else. Windows sign-in still happens as usual. Runs as SYSTEM and is
 * compiled with Add-Type (C# 5), so nothing is installed. Part of the signed "remote-desktop-session" script.
 */
const FORWARD_CS = String.raw`using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;

public static class SentinelForward
{
    public static string Run(string consoleUrl, string relayUrl, string token, string pin, int port, int maxMinutes)
    {
        if (port < 1 || port > 65535) throw new ArgumentException("Bad Remote Desktop port");
        SentinelOS.WsStream ws = SentinelOS.Tunnel.Socket(consoleUrl, relayUrl, pin, "/remote/forward", new[] { "Authorization: Bearer " + token });
        TcpClient rdp = null;
        DateTime started = DateTime.UtcNow;
        Timer limit = new Timer(_ =>
        {
            try { ws.Dispose(); } catch { }
            try { if (rdp != null) rdp.Close(); } catch { }
        }, null, maxMinutes * 60000, Timeout.Infinite);
        try
        {
            NetworkStream ns = null;
            while (true)
            {
                byte[] m = ws.ReadMessage();
                if (m == null) break;
                if (rdp == null)
                {
                    // Only this PC's own Remote Desktop service, connected when the technician's side starts talking.
                    rdp = new TcpClient();
                    rdp.NoDelay = true;
                    rdp.Connect(IPAddress.Loopback, port);
                    ns = rdp.GetStream();
                    NetworkStream fromRdp = ns;
                    Thread up = new Thread(() =>
                    {
                        byte[] buf = new byte[65536];
                        try { int n; while ((n = fromRdp.Read(buf, 0, buf.Length)) > 0) ws.SendFrame(2, buf, 0, n); } catch { }
                        try { ws.Dispose(); } catch { }
                    });
                    up.IsBackground = true;
                    up.Start();
                }
                ns.Write(m, 0, m.Length);
            }
        }
        catch (IOException) { }
        catch (ObjectDisposedException) { }
        finally
        {
            limit.Dispose();
            try { ws.Dispose(); } catch { }
            try { if (rdp != null) rdp.Close(); } catch { }
        }
        if (rdp == null) return "The Remote Desktop session ended before it started.";
        int minutes = (int)Math.Max(1, Math.Round((DateTime.UtcNow - started).TotalMinutes));
        return "The Remote Desktop session ended after " + minutes + " min.";
    }
}
`;

export const REMOTE_FORWARD_CS = `${FORWARD_CS}\n${RELAY_TUNNEL_CS}`;
