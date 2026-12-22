/* The safe default: state on a shared entity that nobody declared fails the build.

   `undeclared` looks at live entities (after a headless run has exercised the game), `scan` reads the source for
   assignments (`c.fuel = ...`) so state behind a rarely taken path is caught too. A name is fine when a component
   syncs it, when a component says it covers it (`covers: { rag: "died, down" }`), or when it's listed as local with a reason. */
export function known(kind) {
  const s = new Set(kind.fields.map((f) => f.key));
  for (const k of Object.keys(kind.covers)) s.add(k);
  for (const [k, why] of Object.entries(kind.local)) {
    if (typeof why !== "string" || why.length < 4) throw new Error(`Ludo Live: ${kind.name}.${k} is marked local without a reason. Say why nobody else needs to see it.`);
    s.add(k);
  }
  return s;
}
export function undeclared(kind, entities) {
  const ok = known(kind), out = new Set();
  for (const e of entities) for (const k of Object.keys(e)) if (!ok.has(k)) out.add(k);
  return [...out].sort();
}
// names: the variables that hold this kind of entity in the game's source, e.g. { car: ["c", "o"], ped: ["pd"] }
export function scan(source, names) {
  const src = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const out = [], line = (i) => src.slice(0, i).split("\n").length;
  const V = names.join("|");
  const one = new RegExp(`(?<![\\w.$])(?:${V})\\.([A-Za-z_$][\\w$]*)\\s*(?:=(?!=)|\\+=|-=|\\*=|/=|\\|\\|=|\\?\\?=|&&=|\\+\\+|--)`, "g");
  let m; while ((m = one.exec(src))) out.push({ key: m[1], line: line(m.index) });
  const all = new RegExp(`Object\\.assign\\((?:${V}),\\s*\\{`, "g");
  while ((m = all.exec(src))) for (const k of keysAt(src, m.index + m[0].length - 1)) out.push({ key: k, line: line(m.index) });
  return out;
}
// the top-level keys of the object literal starting at src[i] === "{"
function keysAt(src, i) {
  const keys = []; let d = 0, word = "", want = true;
  for (let j = i; j < src.length; j++) {
    const ch = src[j];
    if (ch === '"' || ch === "'" || ch === "`") { const q = ch; for (j++; j < src.length && src[j] !== q; j++) if (src[j] === "\\") j++; continue; }
    if (ch === "{" || ch === "[" || ch === "(") { d++; if (d === 1) { want = true; word = ""; } continue; }
    if (ch === "}" || ch === "]" || ch === ")") { d--; if (!d) { if (want && word) keys.push(word); break; } continue; }
    if (d !== 1) continue;
    if (ch === ",") { if (want && word) keys.push(word); want = true; word = ""; continue; }
    if (ch === ":") { if (want && word) keys.push(word); want = false; word = ""; continue; }
    if (want) { if (/[\w$]/.test(ch)) word += ch; else if (ch === ".") want = false; }
  }
  return keys;
}
export function complain(kind, list) {
  return `Online check failed: ${list.map((k) => `"${k}"`).join(", ")} on ${kind.name} ${list.length === 1 ? "is" : "are"} new gameplay state with no sync declaration.\n` +
    `Other players would never see ${list.length === 1 ? "it" : "them"}. Add ${list.length === 1 ? "it" : "each"} to a component in sim/components.js (synced), or to ${kind.name}'s "local" list with the reason nobody else needs it.\n` +
    "See docs/adding-content.md, group 2.";
}
