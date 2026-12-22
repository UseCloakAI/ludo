/* Ludo Live schema: a game declares its shared state once, and the network layer reads the declarations.

     const Health = component("health", { hp: int(), dead: flag() });
     const schema = defineSchema({ ped: { parts: [Transform, Health], local: { mixer: "drawing only" } } });

   A field says how it's packed (its type), how often it's sent (`every`: snapshots between looks, 1 = every one),
   how the other side shows it (`blend`: "line", "turn" or none) and who may set it (`by`: "server" unless said).
   `get`/`set` reach state that isn't a plain property of the entity. `own: true` goes only to the player it belongs to.
   State that is not shared is listed under `local` with the reason; audit.js fails the build on anything in neither. */

const near = (step) => (v) => Math.round((+v || 0) / step);
const type = (pack, unpack, write, read, extra) => (opt = {}) => ({ pack, unpack, write, read, zero: 0, every: 1, by: "server", ...extra, ...opt });
// numbers go out as the difference from the last one sent (the link is reliable and ordered, so both sides know it)
const wDelta = (w, v, last) => w.int(v - (last ?? 0)), rDelta = (r, last) => r.int() + (last ?? 0);
const TAU = Math.PI * 2;

export const fixed = (step, opt) => type(near(step), (p) => p * step, wDelta, rDelta, { blend: "line", step0: step })(opt);
export const int = (opt) => type((v) => Math.round(+v || 0), (p) => p, wDelta, rDelta)(opt);
export const flag = (opt) => type((v) => (v ? 1 : 0), (p) => !!p, (w, v) => w.u8(v), (r) => r.u8())(opt);
export const angle = (opt) => type((v) => ((Math.round((+v || 0) / TAU * 1024) % 1024) + 1024) % 1024, (p) => p / 1024 * TAU,
  (w, v, last) => w.int(((v - (last ?? 0) + 1536) % 1024) - 512), (r, last) => (((last ?? 0) + r.int()) % 1024 + 1024) % 1024, { blend: "turn" })(opt);
export const text = (opt) => type((v) => (v == null ? "" : String(v)), (p) => p, (w, v) => w.str(v), (r) => r.str(), { zero: "" })(opt);
// one of a fixed list
export const oneOf = (list, opt) => type((v) => Math.max(0, list.indexOf(v)), (p) => list[p], (w, v) => w.uint(v), (r) => r.uint(), { list })(opt);
// small structured state that changes rarely (compared as text)
export const data = (opt) => type((v) => (v == null ? "" : JSON.stringify(v)), (p) => (p === "" ? null : JSON.parse(p)), (w, v) => w.str(v), (r) => r.str(), { every: 3, zero: "" })(opt);
// another shared entity
export const ref = (opt) => type(null, null, (w, v) => w.uint(v), (r) => r.uint(), { ref: true })(opt);

export function component(name, fields) { return { name, fields }; }

export function defineSchema(kinds) {
  const out = { kinds: [], byName: {} };
  for (const [name, k] of Object.entries(kinds)) {
    const fields = [], seen = new Map();
    for (const part of k.parts) for (const [key, f] of Object.entries(part.fields)) {
      if (seen.has(key)) throw new Error(`Ludo Live schema: ${name}.${key} is declared by both "${seen.get(key)}" and "${part.name}"`);
      seen.set(key, part.name);
      fields.push({ key, part: part.name, get: (e) => e[key], set: (e, v) => { e[key] = v; }, ...f });
    }
    const kind = { ...k, name, index: out.kinds.length, fields, local: k.local || {}, covers: k.covers || {} };
    kind.zero = fields.map((f) => f.zero);
    kind.fieldAt = Object.fromEntries(fields.map((f, i) => [f.key, i]));
    kind.x = kind.fieldAt.x; kind.z = kind.fieldAt.z;
    out.kinds.push(kind); out.byName[name] = kind;
  }
  return out;
}
// the parts of the schema both sides must agree on, as text (hashed into the version check)
export function schemaText(schema) {
  return schema.kinds.map((k) => k.name + ":" + k.fields.map((f) => `${f.key}/${f.every}/${f.blend || ""}/${f.list ? f.list.join("|") : ""}`).join(",")).join(";");
}
