<#
  SentinelOS Agent
  ----------------
  Reports this computer's health, inventory and security status to your SentinelOS console,
  and runs approved diagnostic commands that a technician requests.

  - Runs every minute as the scheduled task "SentinelOS Agent" (visible in Task Scheduler).
  - A second task, "SentinelOS Agent Watchdog", checks every 30 minutes that the agent is
    still scheduled and running, and repairs it if not. Each task repairs the other.
  - Files live in C:\ProgramData\SentinelOS\Agent and are readable by administrators only.
  - Talks only to the console it was installed from, over HTTPS with a pinned certificate.
  - Only runs code signed with the SentinelOS release key: its own updates, and command scripts
    that are in the signed list of approved scripts (commands.json). Even a console that has been
    taken over can't make it run anything else.
  - Does not record the screen, read personal files, or collect passwords.
  - With agent protection on (Settings in SentinelOS), administrators on this PC can't change,
    stop or delete the agent's files and tasks, and attempts are reported to the console.
  To remove it, remove the PC in SentinelOS, or run uninstall.ps1 in the same folder as
  administrator (with protection on it asks for the PC's removal code).
#>
param([switch]$Enroll, [string]$Token, [switch]$Watchdog, [switch]$RegisterTasks, [switch]$Uninstall, [string]$Code, [string]$By)

$ErrorActionPreference = 'Stop'
$AgentVersion = '0.8.3'
$Root = Join-Path $env:ProgramData 'SentinelOS\Agent'
$ConfigFile = Join-Path $Root 'config.json'
$CredFile = Join-Path $Root 'credential.bin'
$StateFile = Join-Path $Root 'state.json'
$LogFile = Join-Path $Root 'agent.log'
$TaskName = 'SentinelOS Agent'
$WatchdogTask = 'SentinelOS Agent Watchdog'
$RepairFile = Join-Path $Root 'repairs.json'
$TamperFile = Join-Path $Root 'tamper.json'
$ProtectFile = Join-Path $Root 'protect.json'

function Write-Log([string]$Message) {
  try {
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) { Move-Item $LogFile "$LogFile.1" -Force }
    Add-Content -Path $LogFile -Value ("{0} {1}" -f (Get-Date).ToString('s'), $Message) -Encoding UTF8
  } catch { }
}

Add-Type -AssemblyName System.Security
function Protect-Text([string]$Text) { [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($Text), $null, 'LocalMachine') }
function Unprotect-Text([byte[]]$Data) { [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($Data, $null, 'LocalMachine')) }
function Get-Iso($Date) { if ($null -eq $Date) { return $null }; try { return ([datetime]$Date).ToUniversalTime().ToString('o') } catch { return $null } }
function Get-Safe([scriptblock]$Block, $Default = $null) { try { & $Block } catch { $Default } }

if (-not (Test-Path $ConfigFile)) { Write-Log 'No config.json. Reinstall the agent from SentinelOS (Add device).'; exit 1 }
$Config = Get-Content $ConfigFile -Raw | ConvertFrom-Json
$State = @{}
if (Test-Path $StateFile) { try { (Get-Content $StateFile -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $State[$_.Name] = $_.Value } } catch { } }
function Save-State { ($State | ConvertTo-Json -Compress) | Set-Content -Path $StateFile -Encoding UTF8 }

# --- Transport: HTTPS, TLS 1.2, certificate pinned to the console's fingerprint -------------
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
if ($Config.fingerprint) {
  $pin = [string]$Config.fingerprint
  [Net.ServicePointManager]::ServerCertificateValidationCallback = [scriptblock]::Create(
    "param(`$s,`$c,`$ch,`$e) ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash(`$c.GetRawCertData())) -replace '-') -eq '$pin'")
}

# --- Release signatures ---------------------------------------------------------------------------
# The public half of the SentinelOS release key. The private half never leaves the maintainer's
# computer. Signatures cover the file with carriage returns removed (RSA, PKCS #1 v1.5, SHA-256).
$ReleaseKey = '<RSAKeyValue><Modulus>vxl0syGMotXkzbiNzVg2+LSnt0zjvuBR8zePZ/TTrzUgUoyPkijtB9CjiJ/59R68dNvx8abDiM5ZIlaqM+HhvRAe+mBhHamyvLp/tmAcn1QDQ0e1J+74FAMsgyhMw8TxectYxFF1MiNAM6E4yh/qcXMRVhpbNF/NbKBuQu7H34zydxMPcaD8oSLu2NrisIvbJCrn7voN6PoWgCmoTW1GUTSzA6msdapSO5bFci1/BAVzpvHTPEKApD/b+34SvEVnvyx+V2gD1OqBf9jvjAYXXFkC5zi0h1+bG82/4pOYKcfAjKSFmK+OL/yU5aFsGNduyjPfZKexblazSA2k5Yte9kTYiaXIuknt9p+kwaN6p5UPGNtKKUe2Oz6FfIJrXXBQPiesbEz3PnlAPIf5PVAmHiS9xBJyFgXoAgYXU2g7J1RWJl+aUXuSBU/YNz6rlPcJF/YspoT5bcBfHsA9mFOT6IYgt1K5qoVxaShXLX+3WJqswD+m/WN3ir95i91RsrJL</Modulus><Exponent>AQAB</Exponent></RSAKeyValue>'
$CommandsFile = Join-Path $Root 'commands.json'

function Get-CanonicalBytes([byte[]]$Bytes) {
  $text = [Text.Encoding]::UTF8.GetString($Bytes)
  if ($text.Length -gt 0 -and $text[0] -eq [char]0xFEFF) { $text = $text.Substring(1) }
  return [Text.Encoding]::UTF8.GetBytes(($text -replace "`r", ''))
}

function Test-ReleaseSignature([byte[]]$Bytes, [string]$SignatureB64) {
  try {
    $sig = [Convert]::FromBase64String($SignatureB64.Trim())
    $xml = [xml]$ReleaseKey
    $params = New-Object Security.Cryptography.RSAParameters
    $params.Modulus = [Convert]::FromBase64String($xml.RSAKeyValue.Modulus)
    $params.Exponent = [Convert]::FromBase64String($xml.RSAKeyValue.Exponent)
    $rsa = New-Object Security.Cryptography.RSACng
    try {
      $rsa.ImportParameters($params)
      return $rsa.VerifyData((Get-CanonicalBytes $Bytes), $sig, [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    } finally { $rsa.Dispose() }
  } catch { return $false }
}

function Get-Sha256Hex([string]$Text) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try { return (($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes(($Text -replace "`r", ''))) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
}

# Downloads a file and its signature from the console. Returns the text only if the signature is good.
function Get-SignedFile([string]$Name) {
  $file = Invoke-Console 'GET' "/agent/$Name" $null ''
  $sigReply = Invoke-Console 'GET' "/agent/$Name.sig" $null ''
  if ($file.Status -ne 200 -or $sigReply.Status -ne 200) { throw "Could not download $Name (HTTP $($file.Status))" }
  $bytes = $file.Bytes
  $sig = [Text.Encoding]::UTF8.GetString($sigReply.Bytes)
  if (-not (Test-ReleaseSignature $bytes $sig)) { throw "$Name from the console is not signed with the SentinelOS release key" }
  return @{ Bytes = $bytes; Signature = $sig.Trim(); Text = ([Text.Encoding]::UTF8.GetString((Get-CanonicalBytes $bytes))) }
}

function Set-SignatureProblem([string]$What) {
  Write-Log "Signature check: $What"
  $State['signatureError'] = $What
  $State['signatureErrorAt'] = (Get-Date).ToUniversalTime().ToString('o')
}

# The signed list of approved command scripts, checked every time it's read.
function Get-CommandList {
  if (-not (Test-Path $CommandsFile) -or -not (Test-Path "$CommandsFile.sig")) { return $null }
  $bytes = [IO.File]::ReadAllBytes($CommandsFile)
  if (-not (Test-ReleaseSignature $bytes ([IO.File]::ReadAllText("$CommandsFile.sig")))) { Set-SignatureProblem 'The saved list of approved scripts was changed on this PC'; return $null }
  return ([Text.Encoding]::UTF8.GetString((Get-CanonicalBytes $bytes)) | ConvertFrom-Json)
}

function Update-CommandList([string]$WantHash) {
  if ($WantHash -and (Test-Path $CommandsFile) -and (Get-Sha256Hex ([IO.File]::ReadAllText($CommandsFile))) -eq $WantHash) { return }
  try {
    $f = Get-SignedFile 'commands.json'
    [IO.File]::WriteAllBytes($CommandsFile, $f.Bytes)
    [IO.File]::WriteAllText("$CommandsFile.sig", $f.Signature)
    Write-Log 'Updated the signed list of approved scripts'
  } catch { Set-SignatureProblem $_.Exception.Message }
}

# The approved entry for a script, or $null if the script isn't in the signed list.
function Find-ApprovedScript([string]$Script) {
  $list = Get-CommandList
  if (-not $list) { Update-CommandList ''; $list = Get-CommandList }
  if (-not $list) { return $null }
  $hash = Get-Sha256Hex $Script
  return @($list.commands | Where-Object { $_.script -eq $hash -and @($_.platforms) -contains 'windows' }) | Select-Object -First 1
}

function Get-Servers {
  $list = @()
  if ($State['server'] -and $State['server'] -ne 'relay') { $list += [string]$State['server'] }
  foreach ($s in @($Config.servers)) { if ($list -notcontains $s) { $list += [string]$s } }
  return $list
}

# Saves the console's current addresses (for example a new IP or a VPN address), keeping the old ones
# as fallbacks. The certificate pin doesn't change, so a new address can't point somewhere else.
function Update-Servers($servers) {
  $new = @($servers | Where-Object { ([string]$_) -match '^https://[A-Za-z0-9.\-\[\]:]+:\d{1,5}$' } | ForEach-Object { [string]$_ })
  if (-not $new.Count) { return }
  $merged = @()
  foreach ($s in ($new + @($Config.servers))) { if ($s -and $merged -notcontains $s) { $merged += [string]$s } }
  $merged = @($merged | Select-Object -First 10)
  if ((@($Config.servers) -join '|') -eq ($merged -join '|')) { return }
  $Config.servers = $merged
  $Config | ConvertTo-Json | Set-Content -Path $ConfigFile -Encoding UTF8
  Write-Log "Console addresses updated: $($merged -join ', ')"
}

# --- Relay: reaching the console from any network -------------------------------------------------
# Away from the console's network (home, a hotel, 4G), the agent goes through the SentinelOS Relay set
# in the console. TLS is still pinned to the console's certificate inside the relay, so the relay only
# carries encrypted bytes and can't read, change or fake anything. Compiled only when it's needed.
$RelayTunnelSource = @'
// SentinelOS relay tunnel (C# 5, for Windows PowerShell 5.1). Reaches the console through a SentinelOS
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
'@

function Initialize-Tunnel {
  if (-not ('SentinelOS.Tunnel' -as [type])) { Add-Type -TypeDefinition $RelayTunnelSource }
}

# Saves the relay address the console gives at check-in, or removes it when the relay is turned off.
function Update-Relay($relay) {
  $want = $null
  if ($relay -and ([string]$relay) -match '^wss://[A-Za-z0-9.\-]+(:\d{1,5})?/agent/[0-9a-f]{32}$') { $want = [string]$relay }
  if ([string]$Config.relay -eq [string]$want) { return }
  if ($want) { $Config | Add-Member -NotePropertyName relay -NotePropertyValue $want -Force; Write-Log "Relay set: $want" }
  else { $Config.PSObject.Properties.Remove('relay'); Write-Log 'Relay removed' }
  $Config | ConvertTo-Json | Set-Content -Path $ConfigFile -Encoding UTF8
}

# A quick check that an address answers at all, so a PC away from the console's network doesn't
# spend minutes waiting on addresses it can't reach before trying the relay.
function Test-Reachable([string]$Url) {
  try {
    $u = [Uri]$Url
    $c = New-Object Net.Sockets.TcpClient
    try {
      $ar = $c.BeginConnect($u.Host, $u.Port, $null, $null)
      if (-not $ar.AsyncWaitHandle.WaitOne(1500)) { return $false }
      $c.EndConnect($ar)
      return $true
    } finally { $c.Close() }
  } catch { return $false }
}

# The ways to reach the console, best first. Without a relay: the direct addresses. With one: the
# direct addresses that answer, then the relay. While a PC is using the relay it goes straight to it,
# and checks every 5 minutes whether it's back on a network where the console answers directly.
$script:Routes = $null
function Get-Routes {
  if ($null -ne $script:Routes) { return $script:Routes }
  $direct = @(Get-Servers)
  if (-not $Config.relay -or -not $Config.fingerprint) { $script:Routes = $direct; return $direct }
  $list = @()
  $onRelay = $State['server'] -eq 'relay'
  $probeDue = (-not $State['directProbeAt']) -or (((Get-Date) - [datetime]$State['directProbeAt']).TotalMinutes -ge 5)
  if (-not $onRelay -or $probeDue) {
    if ($onRelay) { $State['directProbeAt'] = (Get-Date).ToString('o') }
    foreach ($d in $direct) { if (Test-Reachable $d) { $list += $d; break } }
  }
  $list += 'relay'
  $script:Routes = $list
  return $list
}

# One request to the console, directly or through the relay. Returns @{ Status; Bytes }.
function Invoke-Console([string]$Method, [string]$Path, [byte[]]$Body, [string]$Credential) {
  $lastError = $null
  foreach ($server in @(Get-Routes)) {
    try {
      if ($server -eq 'relay') {
        Initialize-Tunnel
        $headers = @("User-Agent: SentinelOS-Agent/$AgentVersion")
        if ($Method -eq 'POST') { $headers += 'Content-Type: application/json' }
        if ($Credential) { $headers += "Authorization: Bearer $Credential" }
        $r = [SentinelOS.Tunnel]::Request([string]$Config.relay, [string]$Config.fingerprint, $Method, $Path, [string[]]$headers, $Body, 40000)
        $result = @{ Status = [int]$r[0]; Bytes = [byte[]]$r[1] }
      } else {
        $req = [Net.HttpWebRequest]::Create("$server$Path")
        $req.Method = $Method
        $req.UserAgent = "SentinelOS-Agent/$AgentVersion"
        $req.Timeout = 30000
        $req.ReadWriteTimeout = 30000
        if ($Credential) { $req.Headers.Add('Authorization', "Bearer $Credential") }
        if ($Method -eq 'POST') {
          $req.ContentType = 'application/json'
          $len = 0; if ($Body) { $len = $Body.Length }
          $req.ContentLength = $len
          $stream = $req.GetRequestStream(); if ($len) { $stream.Write($Body, 0, $len) }; $stream.Close()
        }
        try { $resp = $req.GetResponse() } catch [Net.WebException] { $resp = $_.Exception.Response; if (-not $resp) { throw } }
        $ms = New-Object IO.MemoryStream
        $rs = $resp.GetResponseStream(); $rs.CopyTo($ms); $rs.Close(); $resp.Close()
        $result = @{ Status = [int]$resp.StatusCode; Bytes = $ms.ToArray() }
      }
      if ($State['server'] -ne $server) {
        if ($server -eq 'relay') { Write-Log 'Reaching SentinelOS through the relay' } elseif ($State['server'] -eq 'relay') { Write-Log "Back on a network where SentinelOS answers directly ($server)" }
        $State['server'] = $server; Save-State
      }
      $script:Routes = @($server) + @($script:Routes | Where-Object { $_ -ne $server })
      return $result
    } catch {
      $lastError = $_.Exception.Message
      Write-Log "Could not reach $server ($lastError)"
    }
  }
  throw "SentinelOS console unreachable: $lastError"
}

function Send-Json([string]$Path, $Object, [string]$Credential) {
  $json = if ($null -eq $Object) { '{}' } else { ConvertTo-Json -InputObject $Object -Depth 8 -Compress }
  $r = Invoke-Console 'POST' $Path ([Text.Encoding]::UTF8.GetBytes($json)) $Credential
  $text = [Text.Encoding]::UTF8.GetString($r.Bytes)
  $body = $null
  if ($text) { try { $body = $text | ConvertFrom-Json } catch { } }
  return @{ Status = $r.Status; Body = $body }
}

# --- What this computer is ----------------------------------------------------------------------
function Get-Facts {
  $os = Get-CimInstance Win32_OperatingSystem
  $cs = Get-CimInstance Win32_ComputerSystem
  $bios = Get-Safe { Get-CimInstance Win32_BIOS }
  $cpu = Get-Safe { @(Get-CimInstance Win32_Processor)[0] }
  $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'"
  $nic = Get-Safe { Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled=True' | Where-Object { $_.DefaultIPGateway } | Select-Object -First 1 }
  $cv = Get-Safe { Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' }
  $display = $null
  if ($cv) { $display = $cv.DisplayVersion; if (-not $display) { $display = $cv.ReleaseId } }
  if (-not $display) { $display = $os.Version }
  $build = [string]$os.BuildNumber
  if ($cv -and $cv.UBR) { $build = "$build.$($cv.UBR)" }
  $ip = $null
  if ($nic) { $ip = @($nic.IPAddress) | Where-Object { $_ -match '^\d{1,3}(\.\d{1,3}){3}$' } | Select-Object -First 1 }
  # Every IPv4 address with its adapter, so the console can use a VPN address when the PC is away.
  $addresses = @(Get-Safe { Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } | Select-Object -First 12 | ForEach-Object { @{ ip = [string]$_.IPAddress; iface = [string]$_.InterfaceAlias } } } @())
  # Tailscale's MagicDNS name, if Tailscale is installed and connected.
  $vpnName = $null
  $ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
  if (Test-Path $ts) {
    $vpnName = Get-Safe {
      $j = (& $ts status --json 2>$null | Out-String) | ConvertFrom-Json
      if ($j.BackendState -eq 'Running' -and $j.Self.DNSName) { ([string]$j.Self.DNSName).TrimEnd('.') } else { $null }
    }
  }
  @{
    hostname       = $env:COMPUTERNAME
    osName         = ($os.Caption -replace '^Microsoft\s+', '').Trim()
    osVersion      = [string]$display
    osBuild        = $build
    manufacturer   = [string]$cs.Manufacturer
    model          = [string]$cs.Model
    serialNumber   = $(if ($bios) { [string]$bios.SerialNumber } else { $null })
    cpuModel       = $(if ($cpu) { ([string]$cpu.Name).Trim() } else { $null })
    cpuCores       = [int]$cs.NumberOfLogicalProcessors
    totalRamBytes  = [double]$cs.TotalPhysicalMemory
    totalDiskBytes = [double]$disk.Size
    freeDiskBytes  = [double]$disk.FreeSpace
    ipAddress      = $ip
    macAddress     = $(if ($nic) { [string]$nic.MACAddress } else { $null })
    addresses      = $addresses
    vpnName        = $vpnName
    uptimeSec      = [int]((Get-Date) - $os.LastBootUpTime).TotalSeconds
  }
}

function Get-Metrics {
  $os = Get-CimInstance Win32_OperatingSystem
  $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'"
  $cpu = Get-Safe { (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime } 0
  $net = Get-Safe { @(Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface) } @()
  $in = 0; $out = 0
  foreach ($n in $net) { $in += [double]$n.BytesReceivedPersec; $out += [double]$n.BytesSentPersec }
  $memPct = 100 * (1 - ([double]$os.FreePhysicalMemory / [double]$os.TotalVisibleMemorySize))
  $diskPct = 0
  if ($disk.Size -gt 0) { $diskPct = 100 * (1 - ([double]$disk.FreeSpace / [double]$disk.Size)) }
  @{
    cpuPercent        = [math]::Round([math]::Min(100, [double]$cpu), 1)
    memoryPercent     = [math]::Round($memPct, 1)
    memoryUsedBytes   = ([double]$os.TotalVisibleMemorySize - [double]$os.FreePhysicalMemory) * 1024
    diskPercent       = [math]::Round($diskPct, 1)
    diskFreeBytes     = [double]$disk.FreeSpace
    netInBytesPerSec  = $in
    netOutBytesPerSec = $out
    processCount      = [int]$os.NumberOfProcesses
  }
}

function Get-Inventory {
  $cores = [math]::Max(1, [int](Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors)
  $apps = @()
  foreach ($key in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*') {
    $apps += @(Get-ItemProperty $key -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName } | ForEach-Object {
        @{ name = ([string]$_.DisplayName).Trim(); version = [string]$_.DisplayVersion; publisher = [string]$_.Publisher; installDate = [string]$_.InstallDate }
      })
  }
  $services = @(Get-CimInstance Win32_Service | ForEach-Object {
      $start = switch ([string]$_.StartMode) { 'Auto' { 'Automatic' } 'Manual' { 'Manual' } 'Disabled' { 'Disabled' } default { [string]$_.StartMode } }
      @{ name = [string]$_.Name; displayName = [string]$_.DisplayName; state = [string]$_.State; startType = $start }
    })
  $procs = @(Get-Safe { Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.Name -ne '_Total' -and $_.Name -ne 'Idle' } | Sort-Object PercentProcessorTime -Descending | Select-Object -First 40 } @() | ForEach-Object {
      @{ pid = [int]$_.IDProcess; name = ([string]$_.Name -replace '#\d+$', ''); cpuPercent = [math]::Round([double]$_.PercentProcessorTime / $cores, 1); memoryBytes = [double]$_.WorkingSetPrivate }
    })
  $adapters = @{}
  foreach ($a in @(Get-Safe { Get-CimInstance Win32_NetworkAdapter -Filter 'PhysicalAdapter=True' } @())) { $adapters[[int]$a.Index] = $a }
  $nics = @(Get-Safe { Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled=True' } @() | ForEach-Object {
      $ad = $adapters[[int]$_.Index]
      $ips = @($_.IPAddress)
      @{
        name       = $(if ($ad -and $ad.NetConnectionID) { [string]$ad.NetConnectionID } else { [string]$_.Description })
        macAddress = [string]$_.MACAddress
        ipv4       = @($ips | Where-Object { $_ -match '^\d{1,3}(\.\d{1,3}){3}$' })
        ipv6       = @($ips | Where-Object { $_ -match ':' })
        gateway    = [string](@($_.DefaultIPGateway) | Select-Object -First 1)
        dnsServers = @($_.DNSServerSearchOrder)
        isUp       = $true
        speedMbps  = $(if ($ad -and $ad.Speed) { [int]([double]$ad.Speed / 1000000) } else { $null })
      }
    })
  $since = (Get-Date).AddHours(-24)
  $events = @()
  $events += @(Get-Safe { Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4625, 4740; StartTime = $since } -MaxEvents 25 } @() | ForEach-Object {
      @{ occurredAt = (Get-Iso $_.TimeCreated); source = 'Security'; eventId = [int]$_.Id; level = 'WARNING'; message = $(if ($_.Id -eq 4740) { 'A user account was locked out.' } else { 'An account failed to sign in.' }) }
    })
  $events += @(Get-Safe { Get-WinEvent -FilterHashtable @{ LogName = 'System'; Level = 1, 2; StartTime = $since } -MaxEvents 25 } @() | ForEach-Object {
      $msg = ([string]$_.Message -split "`r?`n")[0]
      if ($msg.Length -gt 500) { $msg = $msg.Substring(0, 500) }
      @{ occurredAt = (Get-Iso $_.TimeCreated); source = [string]$_.ProviderName; eventId = [int]$_.Id; level = $(if ($_.Level -eq 1) { 'CRITICAL' } else { 'ERROR' }); message = $msg }
    })
  @{ applications = $apps; services = $services; processes = $procs; networkInterfaces = $nics; events = @($events | Where-Object { $_.occurredAt }) }
}

function Get-Posture {
  $defender = @{}
  $mp = Get-Safe { Get-MpComputerStatus }
  if ($mp) {
    $defender = @{ antivirusEnabled = [bool]$mp.AntivirusEnabled; realTimeProtection = [bool]$mp.RealTimeProtectionEnabled; signatureAgeDays = [int]$mp.AntivirusSignatureAge; quickScanAgeDays = [int]$mp.QuickScanAge }
  } else {
    $av = @(Get-Safe { Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct } @())
    if ($av.Count -gt 0) { $defender = @{ antivirusEnabled = [bool](@($av | Where-Object { ($_.productState -band 0x1000) -ne 0 }).Count -gt 0) } }
  }
  $firewall = @{}
  foreach ($p in @(Get-Safe { Get-NetFirewallProfile } @())) { $firewall[([string]$p.Name).ToLower()] = [bool]$p.Enabled }
  $bl = 'Unknown'
  $vol = Get-Safe { Get-BitLockerVolume -MountPoint $env:SystemDrive }
  if ($vol) { $bl = if ([string]$vol.ProtectionStatus -eq 'On') { 'On' } else { 'Off' } }
  else {
    $ev = Get-Safe { Get-CimInstance -Namespace root/cimv2/Security/MicrosoftVolumeEncryption -ClassName Win32_EncryptableVolume -Filter "DriveLetter='$($env:SystemDrive)'" }
    if ($ev) { $bl = if ($ev.ProtectionStatus -eq 1) { 'On' } else { 'Off' } }
  }
  $hf = Get-Safe { Get-HotFix | Where-Object { $_.InstalledOn } | Sort-Object InstalledOn -Descending | Select-Object -First 1 }
  $rdp = @{}
  $ts = Get-Safe { Get-ItemProperty 'HKLM:\System\CurrentControlSet\Control\Terminal Server' }
  if ($ts) {
    $tcp = Get-Safe { Get-ItemProperty 'HKLM:\System\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp' }
    $rdp = @{ enabled = ([int]$ts.fDenyTSConnections -eq 0); nla = $(if ($tcp) { [int]$tcp.UserAuthentication -eq 1 } else { $null }); port = $(if ($tcp) { [int]$tcp.PortNumber } else { $null }) }
  }
  # Microsoft Defender detections from the last 30 days (names looked up once).
  $names = @{}
  foreach ($t in @(Get-Safe { Get-MpThreat } @())) { $names[[string]$t.ThreatID] = [string]$t.ThreatName }
  $threats = @(@(Get-Safe { Get-MpThreatDetection } @()) | Where-Object { $_.InitialDetectionTime -and $_.InitialDetectionTime -gt (Get-Date).AddDays(-30) } | Sort-Object InitialDetectionTime -Descending | Select-Object -First 20 | ForEach-Object {
      @{ id = [string]$_.ThreatID; name = [string]$names[[string]$_.ThreatID]; detectedAt = (Get-Iso $_.InitialDetectionTime); status = [int]$_.ThreatStatusID; resources = @(@($_.Resources) | Select-Object -First 3 | ForEach-Object { [string]$_ }) }
    })
  # Members of the local Administrators group (by SID, so it works in any language).
  $admins = @(Get-Safe { Get-LocalGroupMember -SID 'S-1-5-32-544' | ForEach-Object { @{ name = [string]$_.Name; kind = [string]$_.ObjectClass; source = [string]$_.PrincipalSource } } } $null)
  if (-not $admins -or $admins.Count -eq 0) {
    # Get-LocalGroupMember fails when the group contains a deleted account; ask ADSI instead.
    $group = Get-Safe { (New-Object Security.Principal.SecurityIdentifier 'S-1-5-32-544').Translate([Security.Principal.NTAccount]).Value.Split('\')[-1] }
    if ($group) {
      $admins = @(Get-Safe { @(([ADSI]"WinNT://./$group,group").psbase.Invoke('Members')) | ForEach-Object { $path = [string]$_.GetType().InvokeMember('ADsPath', 'GetProperty', $null, $_, $null); @{ name = ($path -replace '^WinNT://', '' -replace '/', '\'); kind = [string]$_.GetType().InvokeMember('Class', 'GetProperty', $null, $_, $null); source = '' } } } @())
    }
  }
  $cs = Get-Safe { Get-CimInstance Win32_ComputerSystem }
  $directory = @{ joined = $(if ($cs) { [bool]$cs.PartOfDomain } else { $null }); domain = $(if ($cs -and $cs.PartOfDomain) { [string]$cs.Domain } else { $null }); adTools = [bool](Get-Safe { Get-Module -ListAvailable ActiveDirectory }) }
  $reboot = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') -or (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending')
  @{
    defender = $defender
    firewall = $firewall
    bitlocker = @{ protection = $bl }
    remoteDesktop = $rdp
    threats = @($threats)
    localAdmins = @($admins)
    directory = $directory
    updates = @{ lastInstalledAt = $(if ($hf) { Get-Iso $hf.InstalledOn } else { $null }); lastInstalledKb = $(if ($hf) { [string]$hf.HotFixID } else { $null }); rebootRequired = [bool]$reboot }
  }
}

# --- Commands requested from the console -------------------------------------------------------
# Background jobs receive parameters through a JSON file (never a command line), so shell
# characters are only refused for normal jobs. The pattern from the server always applies.
function Test-JobParameters($Spec, $Values, [bool]$ViaFile = $false) {
  foreach ($p in @($Spec)) {
    $v = $null
    if ($Values -and ($Values.PSObject.Properties.Name -contains $p.name)) { $v = $Values.($p.name) }
    if ($null -eq $v -or "$v" -eq '') { if ($p.required) { return "Missing $($p.name)" } else { continue } }
    switch ($p.type) {
      'int' { $n = 0; if (-not [int]::TryParse("$v", [ref]$n) -or $n -lt $p.min -or $n -gt $p.max) { return "Invalid $($p.name)" } }
      'enum' { if (@($p.values) -notcontains "$v") { return "Invalid $($p.name)" } }
      default { if ("$v" -notmatch $p.pattern -or (-not $ViaFile -and "$v" -match '["`$;&|<>]')) { return "Invalid $($p.name)" } }
    }
  }
  return $null
}

function Invoke-Jobs([string]$Credential) {
  $r = Send-Json '/api/agent/jobs' @{} $Credential
  if ($r.Status -ne 200 -or -not $r.Body) { return }
  foreach ($job in @($r.Body.jobs)) {
    if (-not $job) { continue }
    Write-Log "Running command '$($job.name)' ($($job.id))"
    $approved = Find-ApprovedScript ([string]$job.script)
    if (-not $approved) {
      Set-SignatureProblem "Refused the command '$($job.name)': its script isn't in the signed list of approved scripts"
      Send-Json "/api/agent/jobs/$($job.id)" @{ status = 'FAILED'; exitCode = -1; stderr = 'Refused by the agent: this script is not signed with the SentinelOS release key.' } $Credential | Out-Null
      continue
    }
    # The parameter rules come from the signed list, not from the console.
    $bad = Test-JobParameters $approved.parameters $job.parameters ([bool]$job.background)
    if ($bad) { Send-Json "/api/agent/jobs/$($job.id)" @{ status = 'FAILED'; exitCode = -1; stderr = "Rejected by agent: $bad" } $Credential | Out-Null; continue }
    Send-Json "/api/agent/jobs/$($job.id)" @{ status = 'RUNNING' } $Credential | Out-Null
    if ($job.background) { Start-BackgroundJob $job; continue }
    $dir = Join-Path $Root 'jobs'
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $file = Join-Path $dir "$($job.id).ps1"
    Set-Content -Path $file -Value ([string]$job.script) -Encoding UTF8
    $argList = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', "`"$file`"")
    if ($job.parameters) { foreach ($prop in $job.parameters.PSObject.Properties) { $argList += "-$($prop.Name)"; $argList += "`"$($prop.Value)`"" } }
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = Join-Path $PSHOME 'powershell.exe'
    $psi.Arguments = ($argList -join ' ')
    $psi.UseShellExecute = $false; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.CreateNoWindow = $true
    $proc = [Diagnostics.Process]::Start($psi)
    $outTask = $proc.StandardOutput.ReadToEndAsync(); $errTask = $proc.StandardError.ReadToEndAsync()
    $timeout = [int]$job.timeoutSec
    if ($timeout -le 0) { $timeout = 60 }
    if ($proc.WaitForExit($timeout * 1000)) {
      $proc.WaitForExit()
      $status = if ($proc.ExitCode -eq 0) { 'SUCCEEDED' } else { 'FAILED' }
      $result = @{ status = $status; exitCode = $proc.ExitCode; stdout = $outTask.Result; stderr = $errTask.Result }
    } else {
      try { $proc.Kill() } catch { }
      $result = @{ status = 'TIMED_OUT'; exitCode = -1; stderr = "Stopped after $timeout seconds" }
    }
    Remove-Item $file -Force -ErrorAction SilentlyContinue
    Send-Json "/api/agent/jobs/$($job.id)" $result $Credential | Out-Null
    Write-Log "Command $($job.id) finished: $($result.status)"
  }
}

# Long jobs (Windows updates, software installs) run in their own process, so the agent keeps
# checking in every minute while they work. Each one has a folder under jobs\bg\<id>.
function Start-BackgroundJob($job) {
  $dir = Join-Path $Root "jobs\bg\$($job.id)"
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
  Set-Content -Path (Join-Path $dir 'job.ps1') -Value ([string]$job.script) -Encoding UTF8
  $p = @{}
  if ($job.parameters) { foreach ($prop in $job.parameters.PSObject.Properties) { $p[$prop.Name] = [string]$prop.Value } }
  Set-Content -Path (Join-Path $dir 'params.json') -Value ($p | ConvertTo-Json -Compress) -Encoding UTF8
  $runner = @'
$ErrorActionPreference = 'Continue'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$h = @{}
$raw = Get-Content (Join-Path $dir 'params.json') -Raw | ConvertFrom-Json
if ($raw) { foreach ($x in $raw.PSObject.Properties) { $h[$x.Name] = [string]$x.Value } }
$code = 0
try {
  & (Join-Path $dir 'job.ps1') @h 1> (Join-Path $dir 'out.txt') 2> (Join-Path $dir 'err.txt')
  if ($LASTEXITCODE) { $code = $LASTEXITCODE } elseif (-not $?) { $code = 1 }
} catch { ($_ | Out-String) | Add-Content (Join-Path $dir 'err.txt'); $code = 1 }
Set-Content -Path (Join-Path $dir 'exit.txt') -Value $code
'@
  Set-Content -Path (Join-Path $dir 'runner.ps1') -Value $runner -Encoding UTF8
  $proc = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $dir 'runner.ps1')`"") -WindowStyle Hidden -PassThru
  $timeout = [int]$job.timeoutSec
  if ($timeout -le 0) { $timeout = 3600 }
  @{ pid = $proc.Id; started = (Get-Date).ToString('o'); processStart = (Get-Safe { $proc.StartTime.ToString('o') }); timeoutSec = $timeout } | ConvertTo-Json -Compress | Set-Content -Path (Join-Path $dir 'meta.json') -Encoding UTF8
  Write-Log "Started background command $($job.id) (process $($proc.Id))"
}

function Read-JobText([string]$Path) {
  if (-not (Test-Path $Path)) { return '' }
  $t = [string](Get-Content $Path -Raw -ErrorAction SilentlyContinue)
  if ($t.Length -gt 250000) { $t = $t.Substring(0, 250000) }
  return $t
}

function Update-BackgroundJobs([string]$Credential) {
  $base = Join-Path $Root 'jobs\bg'
  if (-not (Test-Path $base)) { return }
  foreach ($d in @(Get-ChildItem $base -Directory -ErrorAction SilentlyContinue)) {
    $metaFile = Join-Path $d.FullName 'meta.json'
    if (-not (Test-Path $metaFile)) { Remove-Item $d.FullName -Recurse -Force -ErrorAction SilentlyContinue; continue }
    $meta = Get-Content $metaFile -Raw | ConvertFrom-Json
    $exitFile = Join-Path $d.FullName 'exit.txt'
    $result = $null
    if (Test-Path $exitFile) {
      $code = [int]((Get-Content $exitFile -Raw).Trim())
      $result = @{ status = $(if ($code -eq 0) { 'SUCCEEDED' } else { 'FAILED' }); exitCode = $code; stdout = (Read-JobText (Join-Path $d.FullName 'out.txt')); stderr = (Read-JobText (Join-Path $d.FullName 'err.txt')) }
    } else {
      $proc = Get-Process -Id ([int]$meta.pid) -ErrorAction SilentlyContinue
      # A process with the same id but a different start time is a new process (the PC restarted).
      $same = $proc -and (-not $meta.processStart -or [math]::Abs(((Get-Safe { $proc.StartTime }) - [datetime]$meta.processStart).TotalSeconds) -lt 5)
      $elapsed = ((Get-Date) - [datetime]$meta.started).TotalSeconds
      if (-not $same) {
        $result = @{ status = 'FAILED'; exitCode = -1; stdout = (Read-JobText (Join-Path $d.FullName 'out.txt')); stderr = 'The command stopped before it finished (the PC may have restarted or shut down).' }
      } elseif ($elapsed -gt [int]$meta.timeoutSec) {
        try { & taskkill.exe /PID ([int]$meta.pid) /T /F 2>&1 | Out-Null } catch { }
        $result = @{ status = 'TIMED_OUT'; exitCode = -1; stdout = (Read-JobText (Join-Path $d.FullName 'out.txt')); stderr = "Stopped after $($meta.timeoutSec) seconds" }
      }
    }
    if ($result) {
      $r = Send-Json "/api/agent/jobs/$($d.Name)" $result $Credential
      if ($r.Status -eq 200 -or $r.Status -eq 404) {
        Remove-Item $d.FullName -Recurse -Force -ErrorAction SilentlyContinue
        Write-Log "Background command $($d.Name) finished: $($result.status)"
      }
    }
  }
}

# --- Self-healing ------------------------------------------------------------------------------
# The agent task runs every minute; the watchdog task runs every 30 minutes and at start-up.
# Each checks the other and repairs it. Repairs are reported to the console.
function Register-AgentTask {
  $action = New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""$Root\agent.ps1"""
  $every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddSeconds(30) -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 3650)
  $boot = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
  Register-ScheduledTask -TaskName $TaskName -Description 'SentinelOS monitoring agent. Reports health to your SentinelOS console every minute. Remove with C:\ProgramData\SentinelOS\Agent\uninstall.ps1.' -Action $action -Trigger $every, $boot -Principal $principal -Settings $settings -Force | Out-Null
}

function Register-WatchdogTask {
  $action = New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""$Root\agent.ps1"" -Watchdog"
  $every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 30) -RepetitionDuration (New-TimeSpan -Days 3650)
  $boot = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
  Register-ScheduledTask -TaskName $WatchdogTask -Description 'Keeps the SentinelOS agent scheduled and running. Removed together with the agent.' -Action $action -Trigger $every, $boot -Principal $principal -Settings $settings -Force | Out-Null
}

function Add-Repair([string]$What) {
  Write-Log "Repair: $What"
  $list = @()
  if (Test-Path $RepairFile) { try { $list = @(Get-Content $RepairFile -Raw | ConvertFrom-Json) } catch { } }
  $list = @(@{ at = (Get-Date).ToUniversalTime().ToString('o'); what = $What }) + @($list | Select-Object -First 9)
  ConvertTo-Json -InputObject @($list) -Compress | Set-Content -Path $RepairFile -Encoding UTF8
}

function Get-RecentRepairs {
  if (-not (Test-Path $RepairFile)) { return @() }
  $cut = (Get-Date).AddDays(-1)
  try { return @(@(Get-Content $RepairFile -Raw | ConvertFrom-Json) | Where-Object { [datetime]$_.at -gt $cut } | ForEach-Object { @{ at = [string]$_.at; what = [string]$_.what } }) } catch { return @() }
}

# Checks one task and repairs it: re-creates it if missing, enables it if disabled,
# and starts it if it hasn't run for longer than MaxIdleMinutes.
function Repair-Task([string]$Name, [scriptblock]$Register, [int]$MaxIdleMinutes) {
  $t = Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue
  if (-not $t) { & $Register; Add-Repair "Re-created the missing task '$Name'"; Add-Tamper "The task '$Name' was deleted. It has been put back."; Set-TaskLock $Name; Start-ScheduledTask -TaskName $Name; return }
  if ($t.State -eq 'Disabled') { Enable-ScheduledTask -TaskName $Name | Out-Null; Add-Repair "Re-enabled the disabled task '$Name'"; Add-Tamper "The task '$Name' was turned off. It has been turned back on."; Start-ScheduledTask -TaskName $Name; return }
  if ($MaxIdleMinutes -gt 0 -and $t.State -ne 'Running') {
    $info = Get-ScheduledTaskInfo -TaskName $Name -ErrorAction SilentlyContinue
    if ($info -and $info.LastRunTime -and $info.LastRunTime.Year -gt 2000 -and ((Get-Date) - $info.LastRunTime).TotalMinutes -gt $MaxIdleMinutes) {
      Start-ScheduledTask -TaskName $Name
      Add-Repair "Restarted '$Name', which hadn't run for $([int]((Get-Date) - $info.LastRunTime).TotalMinutes) minutes"
    }
  }
}

# --- Tamper protection -------------------------------------------------------------------------
# With protection on: the agent's folders belong to SYSTEM and administrators can only read them,
# and its scheduled tasks can only be changed by SYSTEM. An administrator can still get round this
# on purpose (nothing short of a signed driver can stop that), so every change found is put back
# and reported to the console. Removing the agent needs the PC's removal code, checked here as a
# PBKDF2 hash in a file only SYSTEM can read.
$LockedTaskSddl = 'D:P(A;;FA;;;SY)(A;;FRFX;;;BA)'
$OpenTaskSddl = 'D:(A;;FA;;;SY)(A;;FA;;;BA)'

function Add-Tamper([string]$What) {
  Write-Log "Tamper: $What"
  $list = @()
  if (Test-Path $TamperFile) { try { $list = @(@(Get-Content $TamperFile -Raw | ConvertFrom-Json) | ForEach-Object { @{ at = [string]$_.at; what = [string]$_.what } }) } catch { } }
  $list = @(@($list | Select-Object -Last 19) + @(@{ at = (Get-Date).ToUniversalTime().ToString('o'); what = $What }))
  ConvertTo-Json -InputObject @($list) -Compress | Set-Content -Path $TamperFile -Encoding UTF8
}

function Get-PendingTamper {
  if (-not (Test-Path $TamperFile)) { return @() }
  try { return @(@(Get-Content $TamperFile -Raw | ConvertFrom-Json) | ForEach-Object { @{ at = [string]$_.at; what = [string]$_.what } }) } catch { return @() }
}

# Forgets the reports the console has received (keeps any added since).
function Clear-PendingTamper($Sent) {
  $sentAt = @($Sent | ForEach-Object { $_.at })
  $left = @(Get-PendingTamper | Where-Object { $sentAt -notcontains $_.at })
  if ($left.Count) { ConvertTo-Json -InputObject @($left) -Compress | Set-Content -Path $TamperFile -Encoding UTF8 } else { Remove-Item $TamperFile -Force -ErrorAction SilentlyContinue }
}

function Get-Protection {
  if (-not (Test-Path $ProtectFile)) { return $null }
  try { return Get-Content $ProtectFile -Raw | ConvertFrom-Json } catch { return $null }
}

function Save-Protection($p) {
  ($p | ConvertTo-Json -Compress) | Set-Content -Path $ProtectFile -Encoding UTF8
  & icacls.exe $ProtectFile /inheritance:r /grant:r '*S-1-5-18:F' /C /Q | Out-Null
}

function Get-TaskSddl([string]$Name) {
  $svc = New-Object -ComObject Schedule.Service; $svc.Connect()
  return [string]$svc.GetFolder('\').GetTask($Name).GetSecurityDescriptor(4)
}

function Set-TaskSddl([string]$Name, [string]$Sddl) {
  $svc = New-Object -ComObject Schedule.Service; $svc.Connect()
  $svc.GetFolder('\').GetTask($Name).SetSecurityDescriptor($Sddl, 0)
}

# Locks a task that was just re-created, if protection is on.
function Set-TaskLock([string]$Name) {
  $p = Get-Protection
  if (-not $p -or -not $p.on) { return }
  try { Set-TaskSddl $Name $LockedTaskSddl } catch { Write-Log "Could not lock the task '$Name': $($_.Exception.Message)" }
}

function Lock-Agent {
  $parent = Split-Path $Root
  foreach ($f in @($parent, $Root)) {
    & icacls.exe $f /setowner '*S-1-5-18' /T /C /Q | Out-Null
    & icacls.exe $f /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)RX' /C /Q | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "icacls could not lock $f (exit code $LASTEXITCODE)" }
  }
  foreach ($n in @($TaskName, $WatchdogTask)) { Set-TaskSddl $n $LockedTaskSddl }
}

function Unlock-Agent {
  $parent = Split-Path $Root
  & icacls.exe $parent /reset /C /Q | Out-Null
  & icacls.exe $Root /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /C /Q | Out-Null
  foreach ($n in @($TaskName, $WatchdogTask)) { try { Set-TaskSddl $n $OpenTaskSddl } catch { } }
}

# What has been loosened since the agent was locked, as sentences. Empty when everything is in place.
function Test-AgentLock {
  $found = @()
  $parent = Split-Path $Root
  $loose = [Security.AccessControl.FileSystemRights]'Write, Delete, DeleteSubdirectoriesAndFiles, ChangePermissions, TakeOwnership'
  foreach ($f in @($parent, $Root)) {
    $acl = Get-Acl $f
    $owner = Get-Safe { $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value } ''
    if ($owner -ne 'S-1-5-18') { $found += "The owner of $f was changed" }
    $open = @($acl.Access | Where-Object {
        $_.AccessControlType -eq 'Allow' -and ($_.FileSystemRights -band $loose) -and
        (Get-Safe { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } '') -ne 'S-1-5-18' })
    if ($open.Count) { $found += "Someone gave $(@($open | ForEach-Object { [string]$_.IdentityReference } | Select-Object -Unique) -join ', ') permission to change $f" }
  }
  foreach ($n in @($TaskName, $WatchdogTask)) {
    $sd = Get-Safe { Get-TaskSddl $n } $null
    if ($null -ne $sd -and $sd -match '\(A;[^;]*;(FA|GA|GW|FW|0x1f01ff)[^)]*;;;(BA|BU|AU|WD)\)') { $found += "The permissions of the task '$n' were changed" }
  }
  return $found
}

# Applies the console's setting: { enabled, salt, hash, iterations }.
function Sync-Protection($p) {
  if ($null -eq $p) { return }
  $current = Get-Protection
  if ($p.enabled) {
    $changed = -not $current -or -not $current.on -or $current.hash -ne [string]$p.hash
    if ($changed) {
      Save-Protection @{ on = $true; salt = [string]$p.salt; hash = [string]$p.hash; iterations = [int]$p.iterations; checkedAt = $null }
      try { Lock-Agent; $State['protectionError'] = $null; Write-Log 'Agent protection is on' }
      catch { $State['protectionError'] = [string]$_.Exception.Message; Write-Log "Agent protection failed: $($_.Exception.Message)" }
      return
    }
    # Every five minutes, check nothing was loosened. A reinstall from SentinelOS unlocks on purpose.
    if ($current.checkedAt -and ((Get-Date) - [datetime]$current.checkedAt).TotalMinutes -lt 5) { return }
    $reinstalled = Join-Path $Root 'unlocked-by-install.txt'
    $found = @(Test-AgentLock)
    if (Test-Path $reinstalled) { Remove-Item $reinstalled -Force; $found = @() ; $relock = $true } else { $relock = $found.Count -gt 0 }
    foreach ($f in $found) { Add-Tamper "$f. It has been put back." }
    if ($relock -or $State['protectionError']) {
      try { Lock-Agent; $State['protectionError'] = $null } catch { $State['protectionError'] = [string]$_.Exception.Message }
    }
    $current.checkedAt = (Get-Date).ToString('o')
    Save-Protection $current
  } elseif ($current -and $current.on) {
    Unlock-Agent
    Remove-Item $ProtectFile -Force -ErrorAction SilentlyContinue
    $State['protectionError'] = $null
    Write-Log 'Agent protection is off'
  }
}

function Get-ProtectionHealth {
  $p = Get-Protection
  @{ on = [bool]($p -and $p.on); error = $(if ($State['protectionError']) { ([string]$State['protectionError']).Substring(0, [math]::Min(300, ([string]$State['protectionError']).Length)) } else { $null }) }
}

function Test-RemovalCode([string]$Value) {
  $p = Get-Protection
  if (-not $p -or -not $p.on -or -not $p.hash) { return $true }
  $norm = ([string]$Value).ToUpperInvariant() -replace '[^A-Z0-9]', ''
  if (-not $norm) { return $false }
  $kdf = New-Object Security.Cryptography.Rfc2898DeriveBytes($norm, [Text.Encoding]::UTF8.GetBytes([string]$p.salt), [int]$p.iterations)
  $hex = (($kdf.GetBytes(32) | ForEach-Object { $_.ToString('x2') }) -join '')
  return $hex -eq [string]$p.hash
}

function Get-AgentHealth {
  $cut = (Get-Date).AddDays(-1)
  $errs = @(@($State['errorTimes']) | Where-Object { $_ -and ([datetime]$_) -gt $cut })
  @{
    lastRunMs      = $(if ($State['lastRunMs']) { [int]$State['lastRunMs'] } else { $null })
    errors24h      = $errs.Count
    lastError      = $(if ($State['lastError']) { ([string]$State['lastError']).Substring(0, [math]::Min(300, ([string]$State['lastError']).Length)) } else { $null })
    lastErrorAt    = $State['lastErrorAt']
    watchdogTask   = [bool](Get-ScheduledTask -TaskName $WatchdogTask -ErrorAction SilentlyContinue)
    repairs        = @(Get-RecentRepairs)
    psVersion      = [string]$PSVersionTable.PSVersion
    backgroundJobs = @(Get-ChildItem (Join-Path $Root 'jobs\bg') -Directory -ErrorAction SilentlyContinue).Count
    protection     = (Get-ProtectionHealth)
    signatureError = $(if ($State['signatureErrorAt'] -and ([datetime]$State['signatureErrorAt']) -gt (Get-Date).AddDays(-1)) { [string]$State['signatureError'] } else { $null })
    isolatedSince  = $(if (Test-Path $IsolationFile) { try { [string](Get-Content $IsolationFile -Raw | ConvertFrom-Json).since } catch { 'unknown' } } else { $null })
  }
}

# --- Isolation -------------------------------------------------------------------------------------
$IsolationFile = Join-Path $Root 'isolation.json'

# Undoes "Isolate this PC": removes the SentinelOS firewall rules and restores the local policy's profile
# settings saved when it was isolated. Used when the time limit runs out and when the agent is removed.
function Clear-Isolation([string]$Why) {
  if (-not (Test-Path $IsolationFile)) { return }
  $saved = $null
  try { $saved = Get-Content $IsolationFile -Raw | ConvertFrom-Json } catch { }
  Get-NetFirewallRule -PolicyStore localhost -Group 'SentinelOS isolation' -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
  foreach ($p in @('Domain', 'Private', 'Public')) {
    $a = @{ PolicyStore = 'localhost'; Profile = $p }
    foreach ($f in @('Enabled', 'DefaultInboundAction', 'DefaultOutboundAction', 'AllowLocalFirewallRules', 'AllowLocalIPsecRules')) {
      $v = 'NotConfigured'
      if ($saved -and $saved.profiles -and $saved.profiles.$p -and $saved.profiles.$p.$f) { $v = [string]$saved.profiles.$p.$f }
      $a[$f] = $v
    }
    Set-NetFirewallProfile @a
  }
  Remove-Item $IsolationFile -Force -ErrorAction SilentlyContinue
  Write-Log "Released from isolation: $Why"
}

function Test-IsolationExpiry {
  if (-not (Test-Path $IsolationFile)) { return }
  try { $i = Get-Content $IsolationFile -Raw | ConvertFrom-Json } catch { return }
  if ($i.until -and ([datetime]$i.until).ToUniversalTime() -lt (Get-Date).ToUniversalTime()) { Clear-Isolation 'the time limit ran out' }
}

# --- Staff portal ("Get IT help") ------------------------------------------------------------------
$PortalShortcut = 'Get IT help.url'
$PortalOrg = 'O=SentinelOS staff portal'

function Get-PortalShortcutPaths {
  @((Join-Path $env:PUBLIC 'Desktop'), (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs')) | ForEach-Object { Join-Path $_ $PortalShortcut }
}

# Trusts the console's staff-portal certificate on this PC and adds a "Get IT help" shortcut, or removes
# both when the setting is off. Only accepts a certificate that can't sign others (not a CA), was made
# for the portal, and is for web servers, so trusting it can only ever vouch for the portal itself.
function Sync-Portal($p) {
  $enabled = [bool]($p -and $p.enabled -and ([string]$p.url) -match '^https://[A-Za-z0-9.-]+(:\d{1,5})?/portal$')
  $cert = $null
  if ($enabled -and $p.cert) {
    try {
      $pem = [Text.Encoding]::ASCII.GetString([Convert]::FromBase64String([string]$p.cert))
      $der = [Convert]::FromBase64String(($pem -replace '-----[^-]+-----', '' -replace '\s', ''))
      $c = New-Object Security.Cryptography.X509Certificates.X509Certificate2(,$der)
      $bc = $c.Extensions | Where-Object { $_ -is [Security.Cryptography.X509Certificates.X509BasicConstraintsExtension] }
      $eku = $c.Extensions | Where-Object { $_ -is [Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension] }
      $serverAuth = $eku -and @($eku.EnhancedKeyUsages | Where-Object { $_.Value -eq '1.3.6.1.5.5.7.3.1' }).Count -gt 0
      if ($bc -and -not $bc.CertificateAuthority -and $serverAuth -and $c.Subject -match [regex]::Escape($PortalOrg) -and $c.Subject -eq $c.Issuer) { $cert = $c }
      else { Write-Log 'Ignored a staff portal certificate that did not pass the checks' }
    } catch { Write-Log "Could not read the staff portal certificate: $($_.Exception.Message)" }
  }
  $sig = if ($enabled) { "$($p.url)|$(if ($cert) { $cert.Thumbprint } else { '' })" } else { 'off' }
  if ($State['portalSig'] -eq $sig) { return }
  $store = New-Object Security.Cryptography.X509Certificates.X509Store('Root', 'LocalMachine')
  $store.Open('ReadWrite')
  try {
    foreach ($old in @($store.Certificates)) {
      if ($old.Subject -match [regex]::Escape($PortalOrg) -and (-not $cert -or $old.Thumbprint -ne $cert.Thumbprint)) { $store.Remove($old); Write-Log 'Removed an old staff portal certificate' }
    }
    if ($cert -and -not @($store.Certificates | Where-Object { $_.Thumbprint -eq $cert.Thumbprint }).Count) { $store.Add($cert); Write-Log 'Trusted the staff portal certificate' }
  } finally { $store.Close() }
  foreach ($file in Get-PortalShortcutPaths) {
    if ($enabled) {
      $text = '[InternetShortcut]' + [Environment]::NewLine + 'URL=' + [string]$p.url + [Environment]::NewLine + 'IconIndex=0' + [Environment]::NewLine
      Set-Content -Path $file -Value $text -Encoding ASCII
    } elseif (Test-Path $file) { Remove-Item $file -Force }
  }
  $State['portalSig'] = $sig
  Write-Log $(if ($enabled) { "Get IT help shortcut points to $($p.url)" } else { 'Get IT help shortcut removed' })
}

function Remove-Agent([string]$Reason) {
  Write-Log "Removing agent: $Reason"
  try { Sync-Portal $null } catch { }
  try { Clear-Isolation 'the agent was removed' } catch { }
  try { Unregister-ScheduledTask -TaskName $WatchdogTask -Confirm:$false } catch { & schtasks.exe /Delete /TN $WatchdogTask /F 2>&1 | Out-Null }
  try { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false } catch { & schtasks.exe /Delete /TN $TaskName /F 2>&1 | Out-Null }
  Start-Process -FilePath "$env:SystemRoot\System32\cmd.exe" -ArgumentList "/c timeout /t 5 /nobreak >nul & rmdir /s /q `"$Root`" & rmdir `"$(Split-Path $Root)`"" -WindowStyle Hidden
}

function Update-Agent([string]$Latest) {
  if (-not $Latest -or $Latest -eq $AgentVersion) { return }
  try {
    $agent = Get-SignedFile 'agent.ps1'
    [void][scriptblock]::Create($agent.Text)
    if ($agent.Text -notmatch "AgentVersion = '$([regex]::Escape($Latest))'") { return }
    try { $u = Get-SignedFile 'uninstall.ps1'; [void][scriptblock]::Create($u.Text); Set-Content -Path (Join-Path $Root 'uninstall.ps1') -Value $u.Text -Encoding UTF8 } catch { Write-Log "Could not update uninstall.ps1: $($_.Exception.Message)" }
    Set-Content -Path (Join-Path $Root 'agent.ps1') -Value $agent.Text -Encoding UTF8
    Write-Log "Updated agent $AgentVersion -> $Latest"
  } catch {
    if ($_.Exception.Message -match 'not signed') { Set-SignatureProblem "Refused an agent update: $($_.Exception.Message)" }
    Write-Log "Agent update failed: $($_.Exception.Message)"
  }
}

# --- Main ----------------------------------------------------------------------------------------
$started = Get-Date
try {
  if ($RegisterTasks) {
    Register-AgentTask
    Register-WatchdogTask
    # Re-registering resets a task's permissions: lock them again if protection is on.
    Set-TaskLock $TaskName; Set-TaskLock $WatchdogTask
    Write-Log 'Scheduled tasks registered'
    exit 0
  }
  if ($Watchdog) {
    Repair-Task $TaskName { Register-AgentTask } 15
    exit 0
  }
  if ($Uninstall) {
    # Run as SYSTEM by uninstall.ps1. Exit 0 removed, 5 wrong code, 6 too many wrong codes.
    $who = if ($By) { ($By -replace '[^\w .\\-]', '').Substring(0, [math]::Min(80, ($By -replace '[^\w .\\-]', '').Length)) } else { 'someone' }
    $fails = @(@($State['codeFails']) | Where-Object { $_ -and ([datetime]$_) -gt (Get-Date).AddHours(-1) })
    if ($fails.Count -ge 5) { Add-Tamper "$who tried to remove the agent again after 5 wrong removal codes"; exit 6 }
    if (-not (Test-RemovalCode $Code)) {
      $State['codeFails'] = @($fails) + @((Get-Date).ToString('o')); Save-State
      Add-Tamper "$who tried to remove the agent with a wrong removal code"
      exit 5
    }
    try {
      $credential = Unprotect-Text ([IO.File]::ReadAllBytes($CredFile))
      [void](Send-Json '/api/agent/goodbye' @{ by = $who } $credential)
    } catch { Write-Log "Could not tell SentinelOS the agent is being removed: $($_.Exception.Message)" }
    Remove-Agent "removed on the PC by $who with the removal code"
    exit 0
  }
  if ($Enroll) {
    if (-not $Token) { throw 'Missing enrollment token' }
    $agentId = [string]$Config.agentId
    $r = Send-Json '/api/agent/enroll' @{ token = $Token; agentId = $agentId; agentVersion = $AgentVersion; facts = (Get-Facts) } $null
    if ($r.Status -ne 201) { $msg = if ($r.Body -and $r.Body.error) { $r.Body.error } else { "HTTP $($r.Status)" }; throw "Enrollment refused: $msg" }
    [IO.File]::WriteAllBytes($CredFile, (Protect-Text ([string]$r.Body.credential)))
    $State['inventoryAt'] = $null; Save-State
    Write-Log "Enrolled as device $($r.Body.deviceId)"
    exit 0
  }

  if (-not (Test-Path $CredFile)) { Write-Log 'Not enrolled. Reinstall the agent from SentinelOS (Add device).'; exit 1 }
  $credential = Unprotect-Text ([IO.File]::ReadAllBytes($CredFile))
  try { Test-IsolationExpiry } catch { Write-Log "Isolation time check failed: $($_.Exception.Message)" }

  # Once an hour, make sure the watchdog task is still there (each task repairs the other).
  if (-not $State['watchdogCheckedAt'] -or ((Get-Date) - [datetime]$State['watchdogCheckedAt']).TotalMinutes -ge 60) {
    try {
      # First check after installing or updating from an older agent: set the watchdog up quietly.
      if (-not $State['watchdogCheckedAt'] -and -not (Get-ScheduledTask -TaskName $WatchdogTask -ErrorAction SilentlyContinue)) { Register-WatchdogTask; Write-Log 'Watchdog task set up' }
      else { Repair-Task $WatchdogTask { Register-WatchdogTask } 0 }
    } catch { Write-Log "Watchdog check failed: $($_.Exception.Message)" }
    $State['watchdogCheckedAt'] = (Get-Date).ToString('o')
  }

  $tamper = @(Get-PendingTamper)
  $health = Get-AgentHealth
  if ($tamper.Count) { $health.tamper = $tamper }
  $body = @{ agentVersion = $AgentVersion; facts = (Get-Facts); metrics = (Get-Metrics); agentHealth = $health }
  $due = $true
  if ($State['inventoryAt']) { $due = ((Get-Date) - [datetime]$State['inventoryAt']).TotalHours -ge 1 }
  if ($due -or $State['inventoryWanted']) { $body.inventory = Get-Inventory; $body.posture = Get-Posture }

  $r = Send-Json '/api/agent/checkin' $body $credential
  if ($r.Status -eq 410) { Remove-Agent 'device was removed in SentinelOS'; exit 0 }
  if ($r.Status -eq 401) { Write-Log 'Credential rejected. Reinstall the agent from SentinelOS (Add device).'; exit 1 }
  if ($r.Status -ne 200) { throw "Check-in failed: HTTP $($r.Status)" }

  if ($tamper.Count) { Clear-PendingTamper $tamper }
  if ($body.inventory) { $State['inventoryAt'] = (Get-Date).ToString('o'); $State['inventoryWanted'] = $false }
  elseif ($r.Body.inventoryWanted) { $State['inventoryWanted'] = $true }
  Save-State
  try { Sync-Portal $r.Body.portal } catch { Write-Log "Get IT help setup failed: $($_.Exception.Message)" }
  try { Sync-Protection $r.Body.protection } catch { Write-Log "Agent protection check failed: $($_.Exception.Message)" }
  try { Update-Servers $r.Body.servers } catch { Write-Log "Could not update console addresses: $($_.Exception.Message)" }
  try { Update-Relay $r.Body.relay } catch { Write-Log "Could not update the relay address: $($_.Exception.Message)" }
  Update-BackgroundJobs $credential
  try { Update-CommandList ([string]$r.Body.commandsHash) } catch { Write-Log "Could not update the approved scripts: $($_.Exception.Message)" }
  if ($r.Body.pendingJobs -gt 0) { Invoke-Jobs $credential }
  Update-Agent ([string]$r.Body.latestAgentVersion)
  $State['lastRunMs'] = [int]((Get-Date) - $started).TotalMilliseconds
  Save-State
  # Until the next run starts (about a minute after this one), wait for new commands on an open
  # connection, so they start within seconds instead of at the next check-in.
  if ($r.Body.listen) {
    $until = $started.AddSeconds(52)
    while ((Get-Date) -lt $until) {
      $left = [int][math]::Floor(($until - (Get-Date)).TotalSeconds)
      if ($left -lt 2) { break }
      $w = Send-Json '/api/agent/wait' @{ seconds = [math]::Min(25, $left) } $credential
      if ($w.Status -ne 200) { break }
      if ($w.Body.pendingJobs -gt 0) { Invoke-Jobs $credential }
      Update-BackgroundJobs $credential
    }
    Save-State
  }
} catch {
  Write-Log "Error: $($_.Exception.Message)"
  try {
    $State['errorTimes'] = @(@($State['errorTimes']) | Where-Object { $_ -and ([datetime]$_) -gt (Get-Date).AddDays(-1) }) + @((Get-Date).ToString('o'))
    $State['lastError'] = [string]$_.Exception.Message
    $State['lastErrorAt'] = (Get-Date).ToUniversalTime().ToString('o')
    Save-State
  } catch { }
  exit 1
}
