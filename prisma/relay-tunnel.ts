/**
 * C# for reaching the console through a SentinelOS Relay: a WebSocket to the relay, then TLS pinned to
 * the console's certificate inside it, so the relay only carries encrypted bytes. Used by the Windows
 * agent (the same text is in public/agent/agent.ps1, checked by a test) and the remote control helper.
 * C# 5, so Windows PowerShell 5.1 can compile it with Add-Type.
 */
export const RELAY_TUNNEL_CS = String.raw`// SentinelOS relay tunnel (C# 5, for Windows PowerShell 5.1). Reaches the console through a SentinelOS
// Relay: a WebSocket to the relay, then TLS pinned to the console's certificate inside it, so the relay
// only ever carries encrypted bytes. The same source is in agent.ps1 and the remote control helper.
namespace SentinelOS
{
    using System;
    using System.IO;
    using System.Net.Security;
    using System.Net.Sockets;
    using System.Security.Authentication;
    using System.Security.Cryptography;
    using System.Security.Cryptography.X509Certificates;
    using System.Text;

    // A WebSocket client (RFC 6455) over any stream, presented as a stream of binary messages.
    public class WsStream : Stream
    {
        readonly Stream s;
        readonly object writeLock = new object();
        readonly RandomNumberGenerator rng = RandomNumberGenerator.Create();
        byte[] pending;
        int pendingOff;
        bool closed;

        /// <summary>1 for a text message, 2 for binary: the kind of the last message ReadMessage returned.</summary>
        public int LastOpcode;

        public WsStream(Stream inner, string host, string path, string[] headers)
        {
            s = inner;
            byte[] keyBytes = new byte[16];
            rng.GetBytes(keyBytes);
            string key = Convert.ToBase64String(keyBytes);
            StringBuilder req = new StringBuilder();
            req.Append("GET ").Append(path).Append(" HTTP/1.1\r\nHost: ").Append(host)
               .Append("\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ").Append(key).Append("\r\n");
            if (headers != null) foreach (string h in headers) req.Append(h).Append("\r\n");
            req.Append("\r\n");
            byte[] bytes = Encoding.ASCII.GetBytes(req.ToString());
            s.Write(bytes, 0, bytes.Length);
            s.Flush();
            string head = Http.ReadHead(s);
            string first = head.Split('\n')[0];
            if (first.IndexOf(" 101 ", StringComparison.Ordinal) < 0) throw new IOException("Connection refused: " + first.Trim());
            string want;
            using (SHA1 sha = SHA1.Create())
                want = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
            if (Http.Header(head, "sec-websocket-accept") != want) throw new IOException("Not a WebSocket server");
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            while (pending == null || pendingOff >= pending.Length)
            {
                if (closed) return 0;
                pending = ReadMessage();
                pendingOff = 0;
                if (pending == null) { closed = true; return 0; }
            }
            int n = Math.Min(count, pending.Length - pendingOff);
            Buffer.BlockCopy(pending, pendingOff, buffer, offset, n);
            pendingOff += n;
            return n;
        }

        // The next message, or null when the connection closes. Answers pings.
        public byte[] ReadMessage()
        {
            MemoryStream msg = new MemoryStream();
            int kind = 0;
            while (true)
            {
                byte[] h = ReadExact(2);
                if (h == null) return null;
                bool fin = (h[0] & 0x80) != 0;
                int op = h[0] & 0x0F;
                long len = h[1] & 0x7F;
                if (len == 126) { byte[] e = ReadExact(2); if (e == null) return null; len = (e[0] << 8) | e[1]; }
                else if (len == 127) { byte[] e = ReadExact(8); if (e == null) return null; len = 0; for (int i = 0; i < 8; i++) len = (len << 8) | e[i]; }
                if (len > 16 * 1024 * 1024 || len < 0) throw new IOException("Message too large");
                byte[] mask = null;
                if ((h[1] & 0x80) != 0) { mask = ReadExact(4); if (mask == null) return null; }
                byte[] data = len == 0 ? new byte[0] : ReadExact((int)len);
                if (data == null) return null;
                if (mask != null) for (int i = 0; i < data.Length; i++) data[i] ^= mask[i % 4];
                if (op == 8) { try { SendFrame(8, new byte[0], 0, 0); } catch { } return null; }
                if (op == 9) { SendFrame(10, data, 0, data.Length); continue; }
                if (op == 10) continue;
                if (op == 1 || op == 2) kind = op;
                msg.Write(data, 0, data.Length);
                if (fin) { LastOpcode = kind; return msg.ToArray(); }
            }
        }

        byte[] ReadExact(int n)
        {
            byte[] b = new byte[n];
            int got = 0;
            while (got < n)
            {
                int r = s.Read(b, got, n - got);
                if (r <= 0) return null;
                got += r;
            }
            return b;
        }

        public void SendFrame(int op, byte[] data, int offset, int count)
        {
            lock (writeLock)
            {
                MemoryStream f = new MemoryStream(count + 14);
                f.WriteByte((byte)(0x80 | op));
                if (count < 126) f.WriteByte((byte)(0x80 | count));
                else if (count < 65536) { f.WriteByte(0x80 | 126); f.WriteByte((byte)(count >> 8)); f.WriteByte((byte)count); }
                else { f.WriteByte(0x80 | 127); for (int i = 7; i >= 0; i--) f.WriteByte((byte)((long)count >> (8 * i))); }
                byte[] mask = new byte[4];
                rng.GetBytes(mask);
                f.Write(mask, 0, 4);
                byte[] body = new byte[count];
                for (int i = 0; i < count; i++) body[i] = (byte)(data[offset + i] ^ mask[i % 4]);
                f.Write(body, 0, count);
                byte[] all = f.ToArray();
                s.Write(all, 0, all.Length);
                s.Flush();
            }
        }

        public override void Write(byte[] buffer, int offset, int count)
        {
            for (int i = 0; i < count; i += 32768) SendFrame(2, buffer, offset + i, Math.Min(32768, count - i));
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !closed)
            {
                closed = true;
                try { SendFrame(8, new byte[] { 0x03, 0xE8 }, 0, 2); } catch { }
                try { s.Dispose(); } catch { }
            }
            base.Dispose(disposing);
        }

        public override bool CanRead { get { return true; } }
        public override bool CanWrite { get { return true; } }
        public override bool CanSeek { get { return false; } }
        public override long Length { get { throw new NotSupportedException(); } }
        public override long Position { get { throw new NotSupportedException(); } set { throw new NotSupportedException(); } }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) { throw new NotSupportedException(); }
        public override void SetLength(long value) { throw new NotSupportedException(); }
    }

    public static class Http
    {
        public static string ReadHead(Stream s)
        {
            MemoryStream b = new MemoryStream();
            int state = 0;
            while (state < 4)
            {
                int c = s.ReadByte();
                if (c < 0) throw new IOException("Connection closed");
                b.WriteByte((byte)c);
                if (b.Length > 32768) throw new IOException("Reply too large");
                state = (c == '\r' && (state == 0 || state == 2)) ? state + 1 : (c == '\n' && (state == 1 || state == 3)) ? state + 1 : (c == '\r' ? 1 : 0);
            }
            return Encoding.ASCII.GetString(b.ToArray());
        }

        public static string Header(string head, string name)
        {
            foreach (string line in head.Split('\n'))
            {
                int i = line.IndexOf(':');
                if (i > 0 && string.Equals(line.Substring(0, i).Trim(), name, StringComparison.OrdinalIgnoreCase)) return line.Substring(i + 1).Trim();
            }
            return null;
        }

        static byte[] ReadN(Stream s, long n)
        {
            if (n > 64 * 1024 * 1024) throw new IOException("Reply too large");
            byte[] b = new byte[n];
            int got = 0;
            while (got < n)
            {
                int r = s.Read(b, got, (int)(n - got));
                if (r <= 0) throw new IOException("Connection closed");
                got += r;
            }
            return b;
        }

        static string ReadLine(Stream s)
        {
            StringBuilder sb = new StringBuilder();
            while (true)
            {
                int c = s.ReadByte();
                if (c < 0) throw new IOException("Connection closed");
                if (c == '\n') return sb.ToString().TrimEnd('\r');
                sb.Append((char)c);
                if (sb.Length > 1024) throw new IOException("Bad reply");
            }
        }

        // Sends one HTTP/1.1 request on an open connection. Returns { status (int), body (byte[]), keepAlive (bool) }.
        public static object[] Send(Stream s, string method, string path, string[] headers, byte[] body)
        {
            StringBuilder req = new StringBuilder();
            req.Append(method).Append(' ').Append(path).Append(" HTTP/1.1\r\nHost: sentinelos-console\r\nConnection: keep-alive\r\n");
            if (headers != null) foreach (string h in headers) req.Append(h).Append("\r\n");
            int len = body == null ? 0 : body.Length;
            if (method != "GET" || len > 0) req.Append("Content-Length: ").Append(len).Append("\r\n");
            req.Append("\r\n");
            byte[] head = Encoding.ASCII.GetBytes(req.ToString());
            MemoryStream all = new MemoryStream();
            all.Write(head, 0, head.Length);
            if (len > 0) all.Write(body, 0, len);
            byte[] bytes = all.ToArray();
            s.Write(bytes, 0, bytes.Length);
            s.Flush();

            string reply = ReadHead(s);
            string[] first = reply.Split('\n')[0].Split(' ');
            int status = first.Length > 1 ? int.Parse(first[1]) : 0;
            string te = Header(reply, "transfer-encoding");
            string cl = Header(reply, "content-length");
            string conn = Header(reply, "connection");
            bool keepAlive = conn == null || !conn.Equals("close", StringComparison.OrdinalIgnoreCase);
            MemoryStream outBody = new MemoryStream();
            if (te != null && te.ToLowerInvariant().Contains("chunked"))
            {
                while (true)
                {
                    string sizeLine = ReadLine(s);
                    int semi = sizeLine.IndexOf(';');
                    long size = Convert.ToInt64((semi >= 0 ? sizeLine.Substring(0, semi) : sizeLine).Trim(), 16);
                    if (size == 0) { while (ReadLine(s).Length > 0) { } break; }
                    byte[] chunk = ReadN(s, size);
                    outBody.Write(chunk, 0, chunk.Length);
                    if (outBody.Length > 64 * 1024 * 1024) throw new IOException("Reply too large");
                    ReadLine(s);
                }
            }
            else if (cl != null)
            {
                byte[] b = ReadN(s, long.Parse(cl));
                outBody.Write(b, 0, b.Length);
            }
            else if (status != 204 && status != 304 && method != "HEAD")
            {
                byte[] buf = new byte[16384];
                int r;
                while ((r = s.Read(buf, 0, buf.Length)) > 0) { outBody.Write(buf, 0, r); if (outBody.Length > 64 * 1024 * 1024) throw new IOException("Reply too large"); }
                keepAlive = false;
            }
            return new object[] { status, outBody.ToArray(), keepAlive };
        }
    }

    public static class Tunnel
    {
        static Stream current;
        static string currentKey;

        static string Hex(byte[] b)
        {
            StringBuilder sb = new StringBuilder(b.Length * 2);
            foreach (byte x in b) sb.Append(x.ToString("X2"));
            return sb.ToString();
        }

        // Accepts only the console this PC was enrolled with: its certificate must match the pinned fingerprint.
        public static RemoteCertificateValidationCallback PinCheck(string pin)
        {
            string want = (pin ?? "").Replace(":", "").ToUpperInvariant();
            return delegate(object o, X509Certificate c, X509Chain ch, SslPolicyErrors e)
            {
                if (c == null || want.Length != 64) return false;
                using (SHA256 sha = SHA256.Create()) return Hex(sha.ComputeHash(c.GetRawCertData())) == want;
            };
        }

        static TcpClient Connect(string host, int port, int timeoutMs, int readTimeoutMs)
        {
            TcpClient tcp = new TcpClient();
            IAsyncResult ar = tcp.BeginConnect(host, port, null, null);
            if (!ar.AsyncWaitHandle.WaitOne(timeoutMs)) { tcp.Close(); throw new IOException(host + " didn't answer"); }
            tcp.EndConnect(ar);
            tcp.NoDelay = true;
            tcp.ReceiveTimeout = readTimeoutMs;
            tcp.SendTimeout = timeoutMs;
            return tcp;
        }

        // TLS straight to a console address (https://host:port), pinned to its certificate.
        public static Stream Direct(string consoleUrl, string pin, int timeoutMs, int readTimeoutMs)
        {
            Uri u = new Uri(consoleUrl);
            TcpClient tcp = Connect(u.Host, u.Port, timeoutMs, readTimeoutMs);
            try
            {
                SslStream ssl = new SslStream(tcp.GetStream(), false, PinCheck(pin));
                ssl.AuthenticateAsClient(u.Host, null, SslProtocols.Tls12, false);
                return ssl;
            }
            catch { tcp.Close(); throw; }
        }

        public static Stream Open(string relayUrl, string pin, int timeoutMs)
        {
            return Open(relayUrl, pin, timeoutMs, timeoutMs);
        }

        // A WebSocket to the relay (normal certificate checks), then TLS pinned to the console inside it.
        public static Stream Open(string relayUrl, string pin, int timeoutMs, int readTimeoutMs)
        {
            Uri u = new Uri(relayUrl);
            if (u.Scheme != "wss" && !(u.Scheme == "ws" && (u.Host == "127.0.0.1" || u.Host == "localhost"))) throw new ArgumentException("The relay address must start with wss://");
            int port = u.Port > 0 ? u.Port : (u.Scheme == "wss" ? 443 : 80);
            TcpClient tcp = Connect(u.Host, port, timeoutMs, readTimeoutMs);
            Stream st = tcp.GetStream();
            try
            {
                if (u.Scheme == "wss")
                {
                    SslStream outer = new SslStream(st, false, delegate(object o, X509Certificate c, X509Chain ch, SslPolicyErrors e) { return e == SslPolicyErrors.None; });
                    outer.AuthenticateAsClient(u.Host, null, SslProtocols.Tls12, true);
                    st = outer;
                }
                string host = u.IsDefaultPort ? u.Host : u.Host + ":" + port;
                WsStream ws = new WsStream(st, host, u.PathAndQuery, null);
                SslStream inner = new SslStream(ws, false, PinCheck(pin));
                inner.AuthenticateAsClient("sentinelos-console", null, SslProtocols.Tls12, false);
                return inner;
            }
            catch
            {
                try { st.Dispose(); } catch { }
                try { tcp.Close(); } catch { }
                throw;
            }
        }

        // One request to the console through the relay. Keeps the tunnel open for the next request in the
        // same run. Returns { status (int), body (byte[]) }.
        public static object[] Request(string relayUrl, string pin, string method, string path, string[] headers, byte[] body, int timeoutMs)
        {
            string key = relayUrl + "|" + pin;
            for (int attempt = 0; attempt < 2; attempt++)
            {
                bool fresh = false;
                if (current == null || currentKey != key)
                {
                    Close();
                    current = Open(relayUrl, pin, timeoutMs);
                    currentKey = key;
                    fresh = true;
                }
                try
                {
                    object[] r = Http.Send(current, method, path, headers, body);
                    if (!(bool)r[2]) Close();
                    return new object[] { r[0], r[1] };
                }
                catch
                {
                    Close();
                    if (fresh) throw;
                }
            }
            throw new IOException("The relay connection failed");
        }

        public static void Close()
        {
            if (current != null) { try { current.Dispose(); } catch { } }
            current = null;
            currentKey = null;
        }

        // A WebSocket to the console at path (such as /remote/agent): straight to consoleUrl (https://host:port)
        // when it answers, otherwise through the relay. TLS is pinned to the console either way.
        public static WsStream Socket(string consoleUrl, string relayUrl, string pin, string path, string[] headers)
        {
            if (!string.IsNullOrEmpty(consoleUrl) && (string.IsNullOrEmpty(relayUrl) || Reachable(consoleUrl, 2000)))
            {
                try
                {
                    Uri u = new Uri(consoleUrl);
                    return new WsStream(Direct(consoleUrl, pin, 15000, 0), u.Host + ":" + u.Port, path, headers);
                }
                catch { if (string.IsNullOrEmpty(relayUrl)) throw; }
            }
            if (string.IsNullOrEmpty(relayUrl)) throw new IOException("This PC has no way to reach SentinelOS");
            return new WsStream(Open(relayUrl, pin, 20000, 0), "sentinelos-console", path, headers);
        }

        // Quick check whether a direct console address answers, so PCs away from it go to the relay fast.
        public static bool Reachable(string url, int timeoutMs)
        {
            try
            {
                Uri u = new Uri(url);
                using (TcpClient tcp = new TcpClient())
                {
                    IAsyncResult ar = tcp.BeginConnect(u.Host, u.Port, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(timeoutMs)) return false;
                    tcp.EndConnect(ar);
                    return true;
                }
            }
            catch { return false; }
        }
    }
}
`;
