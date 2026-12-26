// What players already have must keep working: every save key a released version wrote is still read somewhere.
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../lowtide");
const KEYS = "lowtide_cash lowtide_character lowtide_garage lowtide_heist lowtide_home_tour lowtide_ludo lowtide_mb_auto lowtide_mental lowtide_mental_mem lowtide_online_character lowtide_outfit lowtide_phone lowtide_settings lowtide_slow lowtide_tips lowtide_xp_base".split(" ");
test("every save key from 0.21.0 is still used by the game", () => {
  const seen = new Set(); for (const d of ["game", "js"]) for (const f of fs.readdirSync(path.join(ROOT, d), { recursive: true })) if (f.endsWith(".js")) for (const m of fs.readFileSync(path.join(ROOT, d, f), "utf8").matchAll(/lowtide_[a-z_0-9]+/g)) seen.add(m[0]);
  assert.deepEqual(KEYS.filter((k) => !seen.has(k)), []);
});
