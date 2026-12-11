/**
 * PowerShell's error text buries the message in noise: the script's path, "CategoryInfo" and
 * "FullyQualifiedErrorId". Keep only what a person needs to read. Pure; other text passes through.
 */
export function cleanPowerShellErrors(text: string): string {
  if (!/CategoryInfo|FullyQualifiedErrorId/.test(text)) return text;
  const out: string[] = [];
  let inMessage = false; // inside a message PowerShell wrapped at the console width
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    if (/^\s*\+\s/.test(line) || !line.trim()) inMessage = false;
    else if (inMessage) {
      out[out.length - 1] = `${out[out.length - 1]} ${line.trim()}`;
      continue;
    }
    if (/^\s*\+\s*(CategoryInfo|FullyQualifiedErrorId|PositionMessage|At line:|\+?\s*~)/.test(line)) continue;
    if (/^\s*\+\s*~+/.test(line)) continue;
    if (/^At (line:|[A-Z]:\\).*char:\d+/.test(line)) continue;
    // "C:\...\jobs\<id>.ps1 : message" -> "message"
    const m = /^[A-Za-z]:\\[^:]*\.ps1\s*:\s*(.*)$/.exec(line);
    if (m) {
      out.push(m[1].trim());
      inMessage = true;
      continue;
    }
    // Continuation lines of a wrapped message are indented by four spaces.
    if (/^ {4}\S/.test(line) && out.length && !/^\s*\+/.test(line)) {
      out[out.length - 1] += " " + line.trim();
      continue;
    }
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
