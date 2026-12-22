// Ludo Live's side door, for Cloak Brain only: the private builds it runs as online servers, and the progress it keeps
// for players (money, stats). Nothing here is for browsers: every call needs the shared key (function secret
// LIVE_SERVER_KEY, the same value as `ludoLiveKey` in the Brain's config). Without the secret set, all of it is off.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { manifest, signBlobs } from "./store.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GAME = /^[a-z0-9-]{1,32}$/;
const DATA_MAX = 16_384;
type Ctx = { admin: SupabaseClient; json: (b: unknown, s?: number) => Response; fail: (e: string, s?: number) => Response };

// Compared as hashes, byte by byte to the end, so timing says nothing about the key.
async function allowed(req: Request) {
  const want = Deno.env.get("LIVE_SERVER_KEY") || "", got = req.headers.get("x-live-key") || "";
  if (want.length < 32) return false;
  const h = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([h(want), h(got)]);
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function live(req: Request, action: string, b: Record<string, any>, x: Ctx): Promise<Response> {
  const { admin, json, fail } = x;
  if (!(await allowed(req))) return fail("Not allowed.", 403);
  const game = String(b.game ?? ""), channel = b.channel === "beta" ? "beta" : "main";
  if (!GAME.test(game)) return fail("No such game.", 404);

  // the newest build of a channel; with `sign`, links for some of its files instead
  if (action === "live-build") {
    const m = await manifest(admin, game, channel === "beta" ? "beta" : "", !b.sign);
    if (!m) return fail("There's no build of that game.", 404);
    if (!b.sign) return json({ manifest: m });
    if (b.version && m.server?.version !== b.version) return fail("That build was replaced.", 409);
    return json({ links: await signBlobs(admin, game, m, b.sign) });
  }

  const user = String(b.user ?? "");
  if (!UUID.test(user)) return fail("No such player.", 404);
  if (action === "live-load") {
    const { data, error } = await admin.from("live_progress").select("data").eq("user_id", user).eq("game_id", game).eq("channel", channel).maybeSingle();
    if (error) throw error;
    return json({ data: data?.data ?? null });
  }
  if (action === "live-save") {
    if (!b.data || typeof b.data !== "object" || Array.isArray(b.data) || JSON.stringify(b.data).length > DATA_MAX) return fail("That progress isn't valid.");
    const { error } = await admin.from("live_progress").upsert({ user_id: user, game_id: game, channel, data: b.data, updated_at: new Date().toISOString() });
    // the account was deleted while they played: nothing to keep, and nothing to try again
    if (error && error.code !== "23503") throw error;
    return json({ ok: true });
  }
  return fail("Unknown action");
}
