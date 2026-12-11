// A small PowerShell syntax check that runs without PowerShell: it reads strings, here-strings,
// comments, escapes and $( ) inside strings the way PowerShell does, and reports brackets that don't
// match. It catches the mistakes that stop a whole script from running (a missing ")" or "}"), which
// otherwise only show up on a real Windows PC.

const PAIRS = { "(": ")", "{": "}", "[": "]" };
const CLOSERS = new Set(Object.values(PAIRS));

/** Problems found, as "line N: ..." sentences. Empty when the brackets all match. */
export function lintPowerShell(src) {
  const s = src.replace(/\r/g, "");
  const problems = [];
  const stack = []; // { ch, line }
  let i = 0;
  let line = 1;
  const at = (k) => s[k] ?? "";
  const lineStart = (k) => k === 0 || s[k - 1] === "\n";

  // Code until `stop` (")" for $( ) inside a string) or the end.
  function code(stop) {
    const base = stack.length;
    while (i < s.length) {
      const c = s[i];
      if (c === "\n") { line++; i++; continue; }
      if (c === "`") { if (at(i + 1) === "\n") line++; i += 2; continue; }
      if (c === "<" && at(i + 1) === "#") { const end = s.indexOf("#>", i + 2); line += count(s.slice(i, end < 0 ? s.length : end)); i = end < 0 ? s.length : end + 2; continue; }
      if (c === "#") { while (i < s.length && s[i] !== "\n") i++; continue; }
      if (c === "@" && (at(i + 1) === "'" || at(i + 1) === '"') && at(i + 2) === "\n") { hereString(at(i + 1)); continue; }
      if (c === "'") { single(); continue; }
      if (c === '"') { double(); continue; }
      if (PAIRS[c]) { stack.push({ ch: c, line }); i++; continue; }
      if (CLOSERS.has(c)) {
        if (stop && c === stop && stack.length === base) { i++; return; }
        const open = stack.pop();
        if (!open || PAIRS[open.ch] !== c) {
          problems.push(`line ${line}: "${c}" doesn't match ${open ? `"${open.ch}" from line ${open.line}` : "anything"}`);
          if (open) stack.push(open);
        }
        i++;
        continue;
      }
      i++;
    }
    if (stop) problems.push(`line ${line}: a "$(" inside a string is never closed`);
  }
  function count(t) { return (t.match(/\n/g) || []).length; }
  function single() {
    const startLine = line;
    i++;
    while (i < s.length) {
      if (s[i] === "\n") line++;
      if (s[i] === "'") { if (at(i + 1) === "'") { i += 2; continue; } i++; return; }
      i++;
    }
    problems.push(`line ${startLine}: a '...' string is never closed`);
  }
  function double() {
    const startLine = line;
    i++;
    while (i < s.length) {
      const c = s[i];
      if (c === "\n") { line++; i++; continue; }
      if (c === "`") { i += 2; continue; }
      if (c === '"') { if (at(i + 1) === '"') { i += 2; continue; } i++; return; }
      if (c === "$" && at(i + 1) === "(") { i += 2; code(")"); continue; }
      i++;
    }
    problems.push(`line ${startLine}: a "..." string is never closed`);
  }
  function hereString(q) {
    const startLine = line;
    i += 3;
    line++;
    while (i < s.length) {
      if (lineStart(i) && s[i] === q && at(i + 1) === "@") { i += 2; return; }
      if (q === '"' && s[i] === "$" && at(i + 1) === "(") { i += 2; code(")"); continue; }
      if (s[i] === "\n") line++;
      i++;
    }
    problems.push(`line ${startLine}: a here-string @${q} is never closed`);
  }

  code(null);
  for (const open of stack) problems.push(`line ${open.line}: "${open.ch}" is never closed`);
  return problems;
}
