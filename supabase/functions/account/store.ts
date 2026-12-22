// Store: game licenses and private delivery. A game listed in `products` is only ever delivered to accounts
// holding a license for it. Builds sit in the private `games` bucket (games/<id>/ludo.json + blobs/<sha256>),
// uploaded by the game repo's CI; nothing about them is public. An owner gets the manifest and short-lived
// signed links for exactly the files they ask for, and every link names one file by its hash.
// Free games (price 0): "Get" adds the license. Admins can grant or revoke a license by username.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "games";
const SIGN_TTL = 6 * 3600;           // seconds a download link stays good (a slow install can ask again)
const SIGN_MAX = 400;                // links per call
const MANIFEST_MS = 60e3;            // how long one instance trusts a manifest it read
const HEX = /^[0-9a-f]{64}$/;
const GAME_RE = /^[a-z0-9-]{1,32}$/;

type Ctx = {
  admin: SupabaseClient; userId: string | null; isAdmin: () => Promise<boolean>;
  json: (b: unknown, s?: number) => Response; fail: (e: string, s?: number, x?: Record<string, unknown>) => Response;
};

const manifests: Record<string, { at: number; m: any }> = {};
// channel "beta": the game's test build (games/<id>/beta.json, same blobs), published from its beta branch
export async function manifest(admin: SupabaseClient, id: string, channel = "", fresh = false) {
  const key = channel ? `${id}:${channel}` : id, c = manifests[key];
  if (c && !fresh && Date.now() - c.at < MANIFEST_MS) return c.m;
  const { data, error } = await admin.storage.from(BUCKET).download(`${id}/${channel === "beta" ? "beta.json" : "ludo.json"}`);
  const m = error || !data ? null : JSON.parse(await data.text());
  manifests[key] = { at: Date.now(), m };
  return m;
}
// short-lived links for files of a build, by hash; hashes that aren't in it are ignored
export async function signBlobs(admin: SupabaseClient, id: string, m: any, hashes: unknown) {
  const want = Array.isArray(hashes) ? [...new Set(hashes.map(String))].filter((h) => HEX.test(h)).slice(0, SIGN_MAX) : [];
  if (!want.length) return undefined;
  const inBuild = new Set(Object.values(m.files as Record<string, [number, string]>).map((f) => f[1]));
  const ok = want.filter((h) => inBuild.has(h));
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrls(ok.map((h) => `${id}/blobs/${h}`), SIGN_TTL);
  if (error) throw error;
  const links: Record<string, string> = {};
  (data || []).forEach((d: any, i: number) => { if (d.signedUrl) links[ok[i]] = d.signedUrl; });
  return links;
}
const owned = async (admin: SupabaseClient, user: string) => {
  const { data, error } = await admin.from("licenses").select("game_id").eq("user_id", user).is("revoked_at", null);
  if (error) throw error;
  return (data || []).map((r) => r.game_id);
};
const product = async (admin: SupabaseClient, id: string) =>
  (await admin.from("products").select("game_id, title, price_cents, currency, active").eq("game_id", id).maybeSingle()).data;

export async function store(action: string, b: Record<string, any>, x: Ctx): Promise<Response> {
  const { admin, userId, json, fail } = x;
  const game = String(b.game ?? "");

  // Every licensed game with its price and latest version (no file list), plus what this account owns.
  if (action === "catalog") {
    const { data: ps, error } = await admin.from("products").select("game_id, title, price_cents, currency, active");
    if (error) throw error;
    const games = await Promise.all((ps || []).map(async (p) => {
      const m = await manifest(admin, p.game_id).catch(() => null);
      return { ...p, available: !!m, version: m?.version ?? null, build: m?.build ?? null, size: m?.size ?? null, release: m?.release ?? null, history: m?.history ?? null };
    }));
    return json({ games, owned: userId ? await owned(admin, userId) : null });
  }

  if (!userId) return fail("Sign in to get games.", 401);
  if (!GAME_RE.test(game) && action !== "licenses") return fail("That game isn’t in the Store.", 404);

  // "Get" on a free game: add the license to this account.
  if (action === "license-get") {
    const p = await product(admin, game);
    if (!p || !p.active) return fail("That game isn’t in the Store.", 404);
    const { data: cur } = await admin.from("licenses").select("revoked_at").eq("user_id", userId).eq("game_id", game).maybeSingle();
    if (cur?.revoked_at) return fail("This account can’t get that game. Contact support.", 403);
    if (!cur) {
      if (p.price_cents > 0) return fail("That game isn’t free.", 402);
      const { error } = await admin.from("licenses").insert({ user_id: userId, game_id: game, source: "free" });
      if (error && !/duplicate/i.test(error.message)) throw error;
    }
    return json({ owned: await owned(admin, userId) });
  }

  if (action === "licenses") return json({ owned: await owned(admin, userId) });

  // The manifest, and signed links for the blobs asked for (by sha256). License holders only; the beta
  // channel (test builds) is testers only: admins, licensed or not.
  if (action === "deliver") {
    const beta = b.channel === "beta";
    if (beta) {
      if (!(await x.isAdmin())) return fail("Beta builds are for testers only. Switch back to Regular in Settings.", 403, { beta: false });
    } else {
      const { data: lic } = await admin.from("licenses").select("game_id").eq("user_id", userId).eq("game_id", game).is("revoked_at", null).maybeSingle();
      if (!lic) return fail("This account doesn’t have a license for that game. Get it from the Store.", 403, { license: false });
    }
    const m = await manifest(admin, game, beta ? "beta" : "");
    if (!m) return fail(beta ? "There’s no beta build of that game right now." : "That game isn’t available to download yet.", 503);
    const links = await signBlobs(admin, game, m, b.sign);
    return json({ manifest: b.sign ? undefined : m, links, ttl: SIGN_TTL });
  }

  // Admins: give or take away a license by username (testers, comps, refunds).
  if (action === "license-grant" || action === "license-revoke") {
    if (!(await x.isAdmin())) return fail("Admins only.", 403);
    const u = String(b.username ?? "").trim().toLowerCase().replace(/^@/, "");
    const { data: p } = await admin.from("profiles").select("id").eq("username", u).maybeSingle();
    if (!p) return fail("No account with that username.", 404);
    if (!(await product(admin, game))) return fail("That game isn’t in the Store.", 404);
    const { error } = action === "license-grant"
      ? await admin.from("licenses").upsert({ user_id: p.id, game_id: game, source: "grant", granted_by: userId, revoked_at: null, created_at: new Date().toISOString() })
      : await admin.from("licenses").update({ revoked_at: new Date().toISOString() }).eq("user_id", p.id).eq("game_id", game);
    if (error) throw error;
    return json({ ok: true });
  }
  return fail("Unknown action");
}
