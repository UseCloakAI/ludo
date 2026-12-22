// Ludo accounts: username + password, optional recovery email, security questions.
//
// Supabase Auth needs an email per user, so an account without one gets a private placeholder address made
// from its username (never shown, never mailed). Players sign in with their username: this function looks
// the account up and signs in on the server, so nobody's email is ever handed to a browser.
// Security answers are bcrypt hashes in a schema the API can't reach; only the ludo_* SQL functions (service
// role only) read them. Wrong passwords and wrong answers lock the username for a while.
import { createClient } from "npm:@supabase/supabase-js@2";
import { social, dropUserSnaps } from "./social.ts";
import { store } from "./store.ts";
import { live } from "./live.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const anon = () => createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });

const PLACEHOLDER = "@players.ludo.invalid";
const REDIRECTS = [/^https:\/\/usecloakai\.github\.io\/ludo\//, /^https:\/\/ludo\.usecloak\.org\//, /^http:\/\/localhost(:\d+)?\//];
export const QUESTIONS = [
  "What was the name of your first pet?",
  "What city were you born in?",
  "What was the first game you ever played?",
  "What is your favourite food?",
  "What was the name of your first school?",
  "What was the make of your first car or bike?",
  "What is your oldest cousin's first name?",
  "What street did you grow up on?",
];

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (error: string, status = 400, extra: Record<string, unknown> = {}) => json({ error, ...extra }, status);

const SEVERITIES = ["info", "general", "status", "critical"];
const SLOT_RE = /^[a-z0-9-]{1,32}$/;
const SAVE_MAX = 1_000_000;   // bytes of JSON per slot
const USER_RE = /^[a-z0-9_]{3,16}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const normUser = (u: unknown) => String(u ?? "").trim().toLowerCase();
const isPlaceholder = (e?: string | null) => !e || e.endsWith(PLACEHOLDER);
function checkPassword(p: unknown) {
  const s = String(p ?? "");
  if (s.length < 8) return "Use at least 8 characters for your password.";
  if (s.length > 72) return "That password is too long (72 characters at most).";
  return null;
}
function checkQuestions(qs: unknown): { q: string[]; a: string[] } | string {
  if (!Array.isArray(qs) || qs.length < 2 || qs.length > 3) return "Pick two security questions.";
  const q = qs.map((x) => String(x?.q ?? "")), a = qs.map((x) => String(x?.a ?? "").trim());
  if (q.some((x) => !QUESTIONS.includes(x))) return "Pick questions from the list.";
  if (new Set(q).size !== q.length) return "Pick two different questions.";
  if (a.some((x) => x.length < 2)) return "Answer each question (2 characters or more).";
  if (a.some((x) => x.length > 80)) return "Keep answers under 80 characters.";
  return { q, a };
}

async function profileByName(username: string) {
  const { data } = await admin.from("profiles").select("id, username, display_name, has_email").eq("username", username).maybeSingle();
  return data;
}
async function sessionFor(email: string, password: string) {
  const { data, error } = await anon().auth.signInWithPassword({ email, password });
  if (error || !data.session) return null;
  const s = data.session;
  return { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at };
}
async function me(id: string) {
  const { data: p } = await admin.from("profiles").select("id, username, display_name, has_email, created_at").eq("id", id).single();
  const { data: u } = await admin.auth.admin.getUserById(id);
  const e = u?.user?.email;
  const masked = isPlaceholder(e) ? null : e!.replace(/^(.)(.*)(@.*)$/, (_m, a, b, c) => a + "•".repeat(Math.min(6, Math.max(2, b.length))) + c);
  const { data: qs } = await admin.rpc("ludo_questions", { p_username: p.username });
  const { data: isAdmin } = await admin.rpc("ludo_is_admin", { p_user: id });
  return { ...p, email: masked, questions: qs || [], admin: !!isAdmin };
}
async function caller(req: Request) {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return null;
  const { data } = await admin.auth.getUser(tok);
  return data?.user || null;
}
// Realtime nudge: tells open Ludos "announcements changed, re-check now". It carries nothing they trust:
// players re-read the table (RLS decides what they see), so a forged nudge can only cause a re-check.
async function nudge(id: number) {
  try {
    await fetch(`${URL_}/realtime/v1/api/broadcast`, { method: "POST", headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: "ludo-announcements", event: "changed", payload: { id } }] }) });
  } catch (e) { console.error("nudge", e); }   // players still get it from the slow poll
}
const lockMsg = (t: string) => `Too many tries. Try again after ${new Date(t).toUTCString().slice(17, 22)} UTC.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return fail("POST only", 405);
  let b: Record<string, any>;
  try { b = await req.json(); } catch { return fail("Bad request"); }

  try {
    switch (b.action) {
      case "questions-list": return json({ questions: QUESTIONS });

      case "available": {
        const u = normUser(b.username);
        if (!USER_RE.test(u)) return json({ available: false, reason: "3 to 16 letters, numbers or underscores." });
        return json({ available: !(await profileByName(u)) });
      }

      case "signup": {
        const u = normUser(b.username), display = String(b.username ?? "").trim();
        if (!USER_RE.test(u)) return fail("Usernames are 3 to 16 letters, numbers or underscores.");
        const pe = checkPassword(b.password); if (pe) return fail(pe);
        const email = String(b.email ?? "").trim().toLowerCase();
        if (email && !EMAIL_RE.test(email)) return fail("That email doesn’t look right.");
        const qs = checkQuestions(b.questions); if (typeof qs === "string") return fail(qs);
        if (await profileByName(u)) return fail("That username is taken.", 409);
        const { data: cu, error } = await admin.auth.admin.createUser({ email: email || u + PLACEHOLDER, password: b.password, email_confirm: true, user_metadata: { username: u } });
        if (error || !cu.user) return fail(/already|registered|exists/i.test(error?.message || "") ? "That email is already on another Ludo account." : "Couldn’t create the account. Try again.", 409);
        const id = cu.user.id;
        const { error: pErr } = await admin.from("profiles").insert({ id, username: u, display_name: display, has_email: !!email });
        if (pErr) { await admin.auth.admin.deleteUser(id); return fail(/duplicate/i.test(pErr.message) ? "That username is taken." : "Couldn’t create the account. Try again.", 409); }
        const { error: aErr } = await admin.rpc("ludo_set_answers", { p_user: id, p_questions: qs.q, p_answers: qs.a });
        if (aErr) { await admin.auth.admin.deleteUser(id); return fail("Couldn’t save your security questions. Try again."); }
        const session = await sessionFor(email || u + PLACEHOLDER, b.password);
        return json({ session, profile: await me(id) });
      }

      case "login": {
        const u = normUser(b.username);
        const { data: lock } = await admin.rpc("ludo_locked", { p_username: u, p_kind: "login" });
        if (lock) return fail(lockMsg(lock), 429);
        const p = USER_RE.test(u) ? await profileByName(u) : null;
        let session = null;
        if (p) {
          const { data: au } = await admin.auth.admin.getUserById(p.id);
          if (au?.user?.email) session = await sessionFor(au.user.email, String(b.password ?? ""));
        }
        if (!session) {
          const { data: l } = await admin.rpc("ludo_attempt", { p_username: u, p_kind: "login", p_ok: false, p_max: 10, p_minutes: 15 });
          return fail(l ? lockMsg(l) : "That username and password don’t match.", l ? 429 : 401);
        }
        await admin.rpc("ludo_attempt", { p_username: u, p_kind: "login", p_ok: true, p_max: 10, p_minutes: 15 });
        return json({ session, profile: await me(p!.id) });
      }

      case "recover-start": {
        // which ways back in this account has (never says what the email is)
        const u = normUser(b.username);
        const p = USER_RE.test(u) ? await profileByName(u) : null;
        if (!p) return fail("There’s no Ludo account with that username.", 404);
        const { data: qs } = await admin.rpc("ludo_questions", { p_username: u });
        return json({ email: p.has_email, questions: qs || [] });
      }

      case "recover-answers": {
        const u = normUser(b.username);
        const pe = checkPassword(b.password); if (pe) return fail(pe);
        const { data: r, error } = await admin.rpc("ludo_check_answers", { p_username: u, p_answers: (b.answers || []).map((x: unknown) => String(x ?? "")) });
        if (error) throw error;
        if (!r.ok) return fail(r.locked_until ? lockMsg(r.locked_until) : "Those answers don’t match.", r.locked_until ? 429 : 401);
        const { data: up, error: uErr } = await admin.auth.admin.updateUserById(r.user_id, { password: b.password });
        if (uErr || !up.user?.email) return fail("Couldn’t set the new password. Try again.");
        await admin.rpc("ludo_attempt", { p_username: u, p_kind: "login", p_ok: true, p_max: 10, p_minutes: 15 });
        return json({ session: await sessionFor(up.user.email, b.password), profile: await me(r.user_id) });
      }

      case "recover-email": {
        const u = normUser(b.username);
        const redirect = String(b.redirect || "");
        const p = USER_RE.test(u) ? await profileByName(u) : null;
        if (p && p.has_email) {
          const { data: au } = await admin.auth.admin.getUserById(p.id);
          const e = au?.user?.email;
          if (e && !isPlaceholder(e)) await anon().auth.resetPasswordForEmail(e, REDIRECTS.some((r) => r.test(redirect)) ? { redirectTo: redirect } : {});
        }
        return json({ ok: true });   // the same answer either way
      }

      // ---- admins only: announcements (checked here, on the server, against ludo_private.admins) ----
      case "announce": case "announcements": case "withdraw": {
        const user = await caller(req);
        if (!user) return fail("Sign in again.", 401);
        const { data: ok } = await admin.rpc("ludo_is_admin", { p_user: user.id });
        if (!ok) return fail("Only Ludo admins can do that.", 403);
        if (b.action === "announce") {
          const severity = String(b.severity ?? "");
          const title = String(b.title ?? "").trim(), body = String(b.body ?? "").trim();
          if (!SEVERITIES.includes(severity)) return fail("Pick a type: info, general, status or critical.");
          if (!title || title.length > 80) return fail("Give it a title (80 characters at most).");
          if (body.length > 500) return fail("Keep the message under 500 characters.");
          const hours = Number(b.hours) || 0;
          const expires_at = hours > 0 ? new Date(Date.now() + Math.min(hours, 336) * 3600e3).toISOString() : null;
          const { data, error } = await admin.from("announcements").insert({ severity, title, body, author: user.id, expires_at }).select("id, severity, title, body, created_at, expires_at").single();
          if (error) throw error;
          await nudge(data.id);
          return json({ announcement: data });
        }
        if (b.action === "withdraw") {
          const { error } = await admin.from("announcements").update({ withdrawn: true }).eq("id", Number(b.id));
          if (error) throw error;
          await nudge(Number(b.id));
        }
        const { data: list } = await admin.from("announcements").select("id, severity, title, body, created_at, expires_at, withdrawn").order("created_at", { ascending: false }).limit(20);
        return json({ announcements: list || [] });
      }

      // ---- signed in: cloud saves (public.saves, written only through ludo_save_put) ----
      case "saves": case "save": {
        const user = await caller(req);
        if (!user) return fail("Sign in again.", 401);
        if (b.action === "saves") {
          // every slot's revision; data only for slots whose revision differs from what the client has
          const have: Record<string, number> = b.have && typeof b.have === "object" ? b.have : {};
          let q = admin.from("saves").select("slot, rev, device, updated_at").eq("user_id", user.id);
          if (Array.isArray(b.only) && b.only.length) q = q.in("slot", b.only.map(String).slice(0, 32));
          const { data: rows, error } = await q;
          if (error) throw error;
          const want = (rows || []).filter((r) => have[r.slot] !== r.rev).map((r) => r.slot);
          const blobs: Record<string, unknown> = {};
          if (want.length) {
            const { data: d, error: e2 } = await admin.from("saves").select("slot, data").eq("user_id", user.id).in("slot", want);
            if (e2) throw e2;
            (d || []).forEach((r) => { blobs[r.slot] = r.data; });
          }
          return json({ saves: (rows || []).map((r) => ({ ...r, data: blobs[r.slot] })) });
        }
        const slot = String(b.slot ?? "");
        if (!SLOT_RE.test(slot)) return fail("That save slot isn’t valid.");
        if (!b.data || typeof b.data !== "object" || Array.isArray(b.data)) return fail("That save isn’t valid.");
        if (new TextEncoder().encode(JSON.stringify(b.data)).length > SAVE_MAX) return fail("That save is too big to sync (1 MB at most).", 413);
        const base = b.force ? null : Math.max(0, Math.floor(Number(b.base) || 0));
        const { data: r, error }: { data: any; error: any } = await admin.rpc("ludo_save_put", { p_user: user.id, p_slot: slot, p_data: b.data, p_base: base, p_device: String(b.device ?? "").slice(0, 80) }).single();
        if (error) throw error;
        if (!r.o_ok) {
          // the cloud moved on: send its copy back so the player can pick
          const { data: cur } = await admin.from("saves").select("slot, rev, device, updated_at, data").eq("user_id", user.id).eq("slot", slot).maybeSingle();
          return json({ conflict: true, save: cur });
        }
        return json({ rev: r.o_rev, updated_at: r.o_at });
      }

      // ---- Cloak Brain only (shared key, checked in live.ts): online servers' builds and players' progress ----
      case "live-build": case "live-load": case "live-save":
        return await live(req, b.action, b, { admin, json, fail });

      // ---- Store: licenses and private game delivery (store.ts). `catalog` works signed out ----
      case "catalog": case "licenses": case "license-get": case "deliver": case "license-grant": case "license-revoke": {
        const user = await caller(req);
        if (!user && b.action !== "catalog") return fail("Sign in again.", 401);
        return await store(b.action, b, { admin, userId: user?.id ?? null, json, fail,
          isAdmin: async () => !!user && !!(await admin.rpc("ludo_is_admin", { p_user: user.id })).data });
      }

      // ---- signed in: social (search, messages, snaps, block / report; admins: moderation) — see social.ts ----
      case "social": case "social-unread": case "social-search": case "social-thread": case "social-send":
      case "snap-start": case "snap-done": case "snap-cancel": case "snap-open":
      case "social-block": case "social-report": case "social-prefs": case "profile": case "played":
      case "friends": case "friend-request": case "friend-respond": case "friend-remove":
      case "mod-reports": case "mod-act": case "mod-snap": {
        const user = await caller(req);
        if (!user) return fail("Sign in again.", 401);
        let adm: boolean | null = null;
        return await social(b.action, b, { admin, url: URL_, service: SERVICE, userId: user.id, json, fail, cors: CORS,
          isAdmin: async () => adm ??= !!(await admin.rpc("ludo_is_admin", { p_user: user.id })).data });
      }

      // ---- signed in ----
      case "me": case "set-email": case "set-questions": case "set-password": case "delete": {
        const user = await caller(req);
        if (!user) return fail("Sign in again.", 401);
        if (b.action === "me") return json({ profile: await me(user.id) });
        // changes need the current password
        if (!(await sessionFor(user.email!, String(b.current ?? "")))) return fail("That’s not your current password.", 401);
        const { data: p } = await admin.from("profiles").select("username").eq("id", user.id).single();
        if (b.action === "set-email") {
          const email = String(b.email ?? "").trim().toLowerCase();
          if (email && !EMAIL_RE.test(email)) return fail("That email doesn’t look right.");
          const { error } = await admin.auth.admin.updateUserById(user.id, { email: email || p!.username + PLACEHOLDER, email_confirm: true });
          if (error) return fail(/already|registered|exists/i.test(error.message) ? "That email is already on another Ludo account." : "Couldn’t change the email.", 409);
          await admin.from("profiles").update({ has_email: !!email }).eq("id", user.id);
        } else if (b.action === "set-questions") {
          const qs = checkQuestions(b.questions); if (typeof qs === "string") return fail(qs);
          const { error } = await admin.rpc("ludo_set_answers", { p_user: user.id, p_questions: qs.q, p_answers: qs.a });
          if (error) return fail("Couldn’t save your security questions.");
        } else if (b.action === "set-password") {
          const pe = checkPassword(b.password); if (pe) return fail(pe);
          const { error } = await admin.auth.admin.updateUserById(user.id, { password: b.password });
          if (error) return fail("Couldn’t change the password.");
        } else if (b.action === "delete") {
          await dropUserSnaps(admin, user.id);   // snap files don't cascade with the account
          await admin.auth.admin.deleteUser(user.id);
          return json({ ok: true });
        }
        return json({ profile: await me(user.id) });
      }
    }
    return fail("Unknown action");
  } catch (e) {
    console.error(e);
    return fail("Something went wrong. Try again.", 500);
  }
});
