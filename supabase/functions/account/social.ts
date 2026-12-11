// Social: username search, friend requests, direct messages, disappearing snaps, block / report, and admin moderation.
// Every rule is enforced here (service role), never in the client: blocks, privacy, mutes, rate limits, the
// 3-unopened-snaps cap (ludo_snap_reserve) and the 10 MB size cap (also the bucket's own limit).
// People are named by username on the wire; account ids never reach other players.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "snaps";
const SNAP_MAX = 10 * 1024 * 1024;     // bytes
const SNAP_ACTIVE = 3;                 // unopened snaps a sender can have out at once
const HOLD_MIN = 10;                   // minutes an opened snap's file is kept, so the viewer can report it
const REASONS = ["bullying", "inappropriate", "spam", "scam", "other"];
const DM = ["everyone", "known", "nobody"];
// [max, window seconds]
const LIMITS: Record<string, [number, number]> = {
  "msg-min": [15, 60], "msg-day": [400, 86400], "new-day": [20, 86400],
  "snap-day": [30, 86400], "search-min": [30, 60], "report-day": [10, 86400], "block-min": [20, 60],
  "play-min": [6, 60], "friend-day": [30, 86400],
};
const DECLINE_DAYS = 7;                // after a decline, the same player can't ask again for this long
const ONLINE_MS = 5 * 60e3;            // seen this recently = online (the client polls every 3 minutes)
const PLAY_MAX = 360;                  // seconds one play-time report can add (the client reports every 5 minutes)

type Ctx = {
  admin: SupabaseClient; url: string; service: string; userId: string; isAdmin: () => Promise<boolean>;
  json: (b: unknown, s?: number) => Response; fail: (e: string, s?: number, x?: Record<string, unknown>) => Response;
  cors: Record<string, string>;
};

const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, max);
const normUser = (u: unknown) => String(u ?? "").trim().toLowerCase().replace(/^@/, "");

let sweptAt = 0;
// Housekeeping, at most every 5 minutes per instance: purge opened snaps after the hold, expire unopened
// ones (7 days) and abandoned uploads (15 min), and drop old rate windows. Storage never grows unbounded.
export async function sweep(admin: SupabaseClient) {
  if (Date.now() - sweptAt < 5 * 60e3) return;
  sweptAt = Date.now();
  try {
    const now = new Date().toISOString(), stale = new Date(Date.now() - 15 * 60e3).toISOString();
    const [a, b, c] = await Promise.all([
      admin.from("snaps").select("id").eq("state", "viewed").lt("purge_at", now).limit(200),
      admin.from("snaps").select("id").eq("state", "sent").lt("expires_at", now).limit(200),
      admin.from("snaps").select("id").eq("state", "pending").lt("created_at", stale).limit(200),
    ]);
    const viewed = (a.data || []).map((r) => r.id), dead = [...(b.data || []), ...(c.data || [])].map((r) => r.id);
    const all = [...viewed, ...dead];
    if (all.length) await admin.storage.from(BUCKET).remove(all.map((id) => id + ".jpg"));
    if (viewed.length) await admin.from("snaps").update({ state: "gone" }).in("id", viewed);
    if (dead.length) await admin.from("snaps").update({ state: "expired" }).in("id", dead);
    await admin.rpc("ludo_rate_sweep");
  } catch (e) { console.error("sweep", e); }
}

// On account deletion: take the account's snap files with it (rows cascade with the user).
export async function dropUserSnaps(admin: SupabaseClient, uid: string) {
  const { data } = await admin.from("snaps").select("id").or(`sender.eq.${uid},recipient.eq.${uid}`).in("state", ["pending", "sent", "viewed", "held"]);
  const ids = (data || []).map((r) => r.id + ".jpg");
  for (let i = 0; i < ids.length; i += 100) await admin.storage.from(BUCKET).remove(ids.slice(i, i + 100));
}

export async function social(action: string, b: Record<string, any>, c: Ctx): Promise<Response> {
  const { admin, userId: me, json, fail } = c;
  const sw = sweep(admin);   // not awaited: never slows the caller down
  (globalThis as any).EdgeRuntime?.waitUntil?.(sw);

  const rate = async (kind: string) => {
    const [max, secs] = LIMITS[kind];
    const { data } = await admin.rpc("ludo_rate", { p_user: me, p_kind: kind, p_max: max, p_secs: secs });
    return data !== false;
  };
  const slow = () => fail("You’re doing that too fast. Take a break and try again soon.", 429);
  const byName = async (u: unknown) => {
    const n = normUser(u);
    if (!/^[a-z0-9_]{3,16}$/.test(n)) return null;
    const { data } = await admin.from("profiles").select("id, username, display_name, social_find, social_dm").eq("username", n).maybeSingle();
    return data;
  };
  const names = async (ids: string[]) => {
    const m = new Map<string, { username: string; display_name: string }>();
    if (!ids.length) return m;
    const { data } = await admin.from("profiles").select("id, username, display_name").in("id", [...new Set(ids)]);
    (data || []).forEach((p) => m.set(p.id, { username: p.username, display_name: p.display_name }));
    return m;
  };
  const blocks = async () => {
    const { data } = await admin.from("social_blocks").select("blocker, blocked").or(`blocker.eq.${me},blocked.eq.${me}`);
    const mine = new Set<string>(), theirs = new Set<string>();
    (data || []).forEach((r) => r.blocker === me ? mine.add(r.blocked) : theirs.add(r.blocker));
    return { mine, theirs };
  };
  const muted = async () => {
    const { data } = await admin.rpc("ludo_social_ban", { p_user: me });
    return data as string | null;
  };
  const mutedMsg = (u: string) => u === "infinity" ? "Messaging is turned off on your account by Ludo’s moderators."
    : `Messaging is paused on your account by Ludo’s moderators until ${new Date(u).toUTCString().slice(5, 22)} UTC.`;
  // May `me` send to `to`? (blocks either way, their privacy setting, deleted accounts)
  const canSend = async (to: any): Promise<string | null> => {
    if (!to) return "There’s no Ludo player with that username.";
    if (to.id === me) return "You can’t message yourself.";
    const { data: bl } = await admin.from("social_blocks").select("blocker").or(`and(blocker.eq.${me},blocked.eq.${to.id}),and(blocker.eq.${to.id},blocked.eq.${me})`).limit(1);
    if (bl && bl.length) return bl[0].blocker === me ? "You’ve blocked this player. Unblock them first." : "You can’t message this player.";
    if (to.social_dm === "nobody") return "This player isn’t taking messages.";
    if (to.social_dm === "known") {
      const { count } = await admin.from("dm_messages").select("id", { count: "exact", head: true }).eq("sender", to.id).eq("recipient", me);
      if (!count) return "This player only takes messages from people they’ve messaged first.";
    }
    return null;
  };
  const isNewChat = async (to: string) => {
    const { count } = await admin.from("dm_messages").select("id", { count: "exact", head: true })
      .or(`and(sender.eq.${me},recipient.eq.${to}),and(sender.eq.${to},recipient.eq.${me})`);
    return !count;
  };
  const nudge = async (uid: string, event = "dm") => {
    try {
      await fetch(`${c.url}/realtime/v1/api/broadcast`, { method: "POST", headers: { apikey: c.service, Authorization: `Bearer ${c.service}`, "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [{ topic: "ludo-dm-" + uid, event, payload: {} }] }) });
    } catch (e) { console.error("dm nudge", e); }
  };
  // ---- friends: one social_friends row per pair (lo < hi) ----
  const pair = (a: string, z: string) => a < z ? { lo: a, hi: z } : { lo: z, hi: a };
  const friendRow = async (other: string) => {
    const p = pair(me, other);
    const { data } = await admin.from("social_friends").select("lo, hi, requester, status, created_at, responded_at").eq("lo", p.lo).eq("hi", p.hi).maybeSingle();
    return data;
  };
  // my side of a pair: friends, requested (I asked), incoming (they asked), or null
  const fstate = (r: any) => !r ? null : r.status === "accepted" ? "friends" : r.status === "pending" ? (r.requester === me ? "requested" : "incoming") : null;
  const myFriendRows = async () => {
    const { data } = await admin.from("social_friends").select("lo, hi, requester, status, created_at, responded_at").or(`lo.eq.${me},hi.eq.${me}`).in("status", ["pending", "accepted"]).limit(1000);
    return (data || []).map((r) => ({ ...r, other: r.lo === me ? r.hi : r.lo }));
  };
  // May `me` send `to` a friend request? (blocks either way, their "who can message you" setting)
  const canFriend = async (to: any): Promise<string | null> => {
    if (!to) return "There’s no Ludo player with that username.";
    if (to.id === me) return "You can’t add yourself.";
    const { data: bl } = await admin.from("social_blocks").select("blocker").or(`and(blocker.eq.${me},blocked.eq.${to.id}),and(blocker.eq.${to.id},blocked.eq.${me})`).limit(1);
    if (bl && bl.length) return bl[0].blocker === me ? "You’ve blocked this player. Unblock them first." : "You can’t add this player.";
    if (to.social_dm === "nobody") return "This player isn’t taking friend requests.";
    if (to.social_dm === "known") {
      const { count } = await admin.from("dm_messages").select("id", { count: "exact", head: true }).eq("sender", to.id).eq("recipient", me);
      if (!count) return "This player only takes friend requests from people they’ve messaged.";
    }
    return null;
  };
  const incoming = async (mine: Set<string>, theirs: Set<string>) => {
    const { data } = await admin.from("social_friends").select("requester, created_at").or(`lo.eq.${me},hi.eq.${me}`).eq("status", "pending").neq("requester", me).order("created_at", { ascending: false }).limit(200);
    return (data || []).filter((r) => !mine.has(r.requester) && !theirs.has(r.requester));
  };

  // what a player sees of a snap: sent (waiting to be opened), viewed, or expired
  const snapView = (s: any) => s && ({
    id: s.id, expires_at: s.expires_at,
    state: s.state === "held" || s.state === "gone" ? "viewed" : s.state === "sent" && new Date(s.expires_at) < new Date() ? "expired" : s.state,
  });

  switch (action) {
    // ---- overview: conversations, unread, my settings, blocked list, snap slots ----
    case "social": {
      const { mine, theirs } = await blocks();
      const [{ data: out }, { data: inn }] = await Promise.all([
        admin.from("dm_messages").select("id, sender, recipient, body, snap_id, created_at, read_at").eq("sender", me).eq("removed", false).order("created_at", { ascending: false }).limit(300),
        admin.from("dm_messages").select("id, sender, recipient, body, snap_id, created_at, read_at").eq("recipient", me).eq("removed", false).order("created_at", { ascending: false }).limit(300),
      ]);
      const convo = new Map<string, any>();
      [...(out || []), ...(inn || [])].sort((x, y) => y.id - x.id).forEach((m) => {
        const other = m.sender === me ? m.recipient : m.sender;
        if (mine.has(other) || theirs.has(other)) return;
        let cv = convo.get(other);
        if (!cv) convo.set(other, cv = { other, last: { body: m.body, snap: !!m.snap_id, mine: m.sender === me, at: m.created_at }, unread: 0 });
        if (m.recipient === me && !m.read_at) cv.unread++;
      });
      const list = [...convo.values()].slice(0, 60);
      const nm = await names([...list.map((x) => x.other), ...mine]);
      const { data: p } = await admin.from("profiles").select("social_find, social_dm, social_online").eq("id", me).single();
      const { count: active } = await admin.from("snaps").select("id", { count: "exact", head: true }).eq("sender", me).gt("expires_at", new Date().toISOString())
        .or(`state.eq.sent,and(state.eq.pending,created_at.gt.${new Date(Date.now() - 15 * 60e3).toISOString()})`);
      const m = await muted();
      const reqs = await incoming(mine, theirs);
      return json({
        requests: reqs.length,
        conversations: list.filter((x) => nm.has(x.other)).map((x) => ({ user: nm.get(x.other), last: x.last, unread: x.unread })),
        blocked: [...mine].filter((id) => nm.has(id)).map((id) => nm.get(id)),
        prefs: { find: p?.social_find ?? true, dm: p?.social_dm ?? "everyone", online: p?.social_online ?? true },
        snaps: { active: active || 0, max: SNAP_ACTIVE, max_bytes: SNAP_MAX },
        muted: m ? mutedMsg(m) : null,
        admin: await c.isAdmin(),
      });
    }

    case "social-unread": {
      await admin.from("profiles").update({ last_seen: new Date().toISOString() }).eq("id", me);   // presence
      const { mine, theirs } = await blocks();
      const { data } = await admin.from("dm_messages").select("sender").eq("recipient", me).is("read_at", null).eq("removed", false).order("id", { ascending: false }).limit(200);
      const ok = (data || []).filter((r) => !mine.has(r.sender) && !theirs.has(r.sender));
      const reqs = await incoming(mine, theirs);
      const nm = await names([ok[0]?.sender, reqs[0]?.requester].filter(Boolean) as string[]);
      const from = ok.length ? nm.get(ok[0].sender) : null, rf = reqs.length ? nm.get(reqs[0].requester) : null;
      return json({ unread: ok.length, from: from ? from.display_name || from.username : null,
        requests: reqs.length, request_from: rf ? rf.display_name || rf.username : null });
    }

    case "social-search": {
      const q = normUser(b.q).replace(/[^a-z0-9_]/g, "");
      if (q.length < 2) return json({ results: [] });
      if (!(await rate("search-min"))) return slow();
      const { mine, theirs } = await blocks();
      const { data } = await admin.from("profiles").select("id, username, display_name").eq("social_find", true).like("username", q.replace(/_/g, "\\_") + "%").neq("id", me).order("username").limit(25);
      const found = (data || []).filter((p) => !theirs.has(p.id)).slice(0, 20);
      const fr = new Map((await myFriendRows()).map((r) => [r.other, fstate(r)]));
      return json({ results: found.map((p) => ({ username: p.username, display_name: p.display_name, blocked: mine.has(p.id), friend: fr.get(p.id) || null })) });
    }

    case "social-thread": {
      const other = await byName(b.with);
      if (!other || other.id === me) return fail("There’s no Ludo player with that username.", 404);
      const { mine, theirs } = await blocks();
      if (theirs.has(other.id)) return fail("There’s no Ludo player with that username.", 404);
      let q = admin.from("dm_messages").select("id, sender, body, snap_id, created_at, read_at")
        .or(`and(sender.eq.${me},recipient.eq.${other.id}),and(sender.eq.${other.id},recipient.eq.${me})`).eq("removed", false)
        .order("id", { ascending: false }).limit(50);
      if (b.before) q = q.lt("id", Number(b.before));
      const { data: msgs, error } = await q;
      if (error) throw error;
      const sids = (msgs || []).map((m) => m.snap_id).filter(Boolean);
      const snaps = new Map<string, any>();
      if (sids.length) {
        const { data: ss } = await admin.from("snaps").select("id, state, expires_at").in("id", sids);
        (ss || []).forEach((s) => snaps.set(s.id, s));
      }
      // mark what they sent me as read
      const unread = (msgs || []).filter((m) => m.sender === other.id && !m.read_at).map((m) => m.id);
      if (unread.length) {
        await admin.from("dm_messages").update({ read_at: new Date().toISOString() }).in("id", unread);
        const seen = nudge(other.id, "seen");   // their open chat flips Delivered to Read
        (globalThis as any).EdgeRuntime?.waitUntil?.(seen);
      }
      const why = mine.has(other.id) ? "You’ve blocked this player." : await canSend(other);
      return json({
        user: { username: other.username, display_name: other.display_name },
        blocked: mine.has(other.id), can_send: !why, why, friend: fstate(await friendRow(other.id)),
        messages: (msgs || []).reverse().map((m) => ({ id: m.id, mine: m.sender === me, body: m.body, at: m.created_at, read: !!m.read_at,
          snap: m.snap_id ? (snapView(snaps.get(m.snap_id)) || { id: m.snap_id, state: "expired" }) : (m.body == null ? { state: "expired" } : null) })),
      });
    }

    case "social-send": {
      const body = clean(b.body, 500);
      if (!body) return fail("Write a message first.");
      const m = await muted(); if (m) return fail(mutedMsg(m), 403);
      const to = await byName(b.to);
      const why = await canSend(to); if (why) return fail(why, 403);
      if (!(await rate("msg-min")) || !(await rate("msg-day"))) return slow();
      if (await isNewChat(to!.id) && !(await rate("new-day"))) return fail("You’ve started a lot of new chats today. Try again tomorrow.", 429);
      const { data, error } = await admin.from("dm_messages").insert({ sender: me, recipient: to!.id, body }).select("id, created_at").single();
      if (error) throw error;
      await nudge(to!.id);
      return json({ message: { id: data.id, mine: true, body, at: data.created_at, read: false, snap: null } });
    }

    // ---- snaps: reserve a slot + signed upload URL, then confirm ----
    case "snap-start": {
      const bytes = Math.floor(Number(b.bytes) || 0);
      if (bytes <= 0 || bytes > SNAP_MAX) return fail("Snaps must be under 10 MB.", 413);
      const m = await muted(); if (m) return fail(mutedMsg(m), 403);
      const to = await byName(b.to);
      const why = await canSend(to); if (why) return fail(why, 403);
      if (!(await rate("snap-day"))) return fail("That’s a lot of snaps today. Try again tomorrow.", 429);
      if (await isNewChat(to!.id) && !(await rate("new-day"))) return fail("You’ve started a lot of new chats today. Try again tomorrow.", 429);
      const { data: id, error } = await admin.rpc("ludo_snap_reserve", { p_sender: me, p_recipient: to!.id, p_max: SNAP_ACTIVE, p_bytes: bytes });
      if (error) throw error;
      if (!id) return fail(`You have ${SNAP_ACTIVE} snaps nobody has opened yet. Wait until one is opened or expires.`, 429, { full: true });
      const { data: up, error: uErr } = await admin.storage.from(BUCKET).createSignedUploadUrl(id + ".jpg");
      if (uErr || !up) { await admin.from("snaps").delete().eq("id", id); throw uErr || new Error("no upload url"); }
      return json({ id, upload: up.signedUrl });
    }

    case "snap-done": {
      const id = String(b.id ?? "");
      const { data: s } = await admin.from("snaps").select("id, sender, recipient, state").eq("id", id).maybeSingle();
      if (!s || s.sender !== me || s.state !== "pending") return fail("That snap isn’t waiting to be sent.", 409);
      const { data: files } = await admin.storage.from(BUCKET).list("", { search: id + ".jpg", limit: 1 });
      const f = (files || []).find((x) => x.name === id + ".jpg");
      const size = Number(f?.metadata?.size || 0);
      if (!f || !size) return fail("The snap didn’t upload. Try again.", 409);
      if (size > SNAP_MAX) { await admin.storage.from(BUCKET).remove([id + ".jpg"]); await admin.from("snaps").delete().eq("id", id); return fail("Snaps must be under 10 MB.", 413); }
      await admin.from("snaps").update({ state: "sent", sent_at: new Date().toISOString(), bytes: size }).eq("id", id);
      const { data, error } = await admin.from("dm_messages").insert({ sender: me, recipient: s.recipient, snap_id: id }).select("id, created_at").single();
      if (error) throw error;
      await nudge(s.recipient);
      const { data: sv } = await admin.from("snaps").select("id, state, expires_at").eq("id", id).single();
      return json({ message: { id: data.id, mine: true, body: null, at: data.created_at, read: false, snap: snapView(sv) } });
    }

    case "snap-cancel": {
      const id = String(b.id ?? "");
      const { data: s } = await admin.from("snaps").select("sender, state").eq("id", id).maybeSingle();
      if (s && s.sender === me && s.state === "pending") { await admin.storage.from(BUCKET).remove([id + ".jpg"]); await admin.from("snaps").delete().eq("id", id); }
      return json({ ok: true });
    }

    // Open a snap: once only. Serves the bytes and marks it opened; the file is purged after HOLD_MIN minutes
    // (or kept for moderators if the viewer reports it in that time).
    case "snap-open": {
      const id = String(b.id ?? "");
      const { data: upd } = await admin.from("snaps").update({ state: "viewed", viewed_at: new Date().toISOString(), purge_at: new Date(Date.now() + HOLD_MIN * 60e3).toISOString() })
        .eq("id", id).eq("recipient", me).eq("state", "sent").gt("expires_at", new Date().toISOString()).select("id, sender").maybeSingle();
      if (!upd) return fail("This snap has already been opened or has expired.", 410);
      const { data: blob, error } = await admin.storage.from(BUCKET).download(id + ".jpg");
      if (error || !blob) return fail("This snap couldn’t be loaded.", 410);
      await admin.from("dm_messages").update({ read_at: new Date().toISOString() }).eq("snap_id", id).is("read_at", null);
      nudge(upd.sender, "seen");
      return new Response(blob, { headers: { ...c.cors, "Content-Type": blob.type || "image/jpeg", "Cache-Control": "no-store" } });
    }

    // ---- safety ----
    case "social-block": {
      const other = await byName(b.user);
      if (!other || other.id === me) return fail("There’s no Ludo player with that username.", 404);
      if (!(await rate("block-min"))) return slow();
      if (b.on === false) {
        await admin.from("social_blocks").delete().eq("blocker", me).eq("blocked", other.id);
      } else {
        await admin.from("social_blocks").upsert({ blocker: me, blocked: other.id });
        const fp = pair(me, other.id);   // blocking ends a friendship and any request between you
        await admin.from("social_friends").delete().eq("lo", fp.lo).eq("hi", fp.hi);
        // their unopened snaps to me can never be delivered now: drop them
        const { data: ss } = await admin.from("snaps").select("id").eq("sender", other.id).eq("recipient", me).in("state", ["pending", "sent"]);
        const ids = (ss || []).map((s) => s.id);
        if (ids.length) { await admin.storage.from(BUCKET).remove(ids.map((i) => i + ".jpg")); await admin.from("snaps").update({ state: "expired" }).in("id", ids); }
      }
      return json({ ok: true, blocked: b.on !== false });
    }

    case "social-report": {
      const other = await byName(b.user);
      if (!other || other.id === me) return fail("There’s no Ludo player with that username.", 404);
      const reason = String(b.reason ?? "");
      if (!REASONS.includes(reason)) return fail("Pick a reason.");
      if (!(await rate("report-day"))) return fail("You’ve sent a lot of reports today. Our moderators will look at them.", 429);
      let message_id: number | null = null, message_body: string | null = null, snap_id: string | null = null;
      if (b.message) {
        const { data: msg } = await admin.from("dm_messages").select("id, sender, recipient, body, snap_id").eq("id", Number(b.message)).maybeSingle();
        // only a message this player sent to the reporter
        if (msg && msg.sender === other.id && msg.recipient === me) {
          message_id = msg.id; message_body = msg.body; snap_id = msg.snap_id;
          if (snap_id) {
            // keep the image for moderators if it hasn't been purged yet
            await admin.from("snaps").update({ state: "held", purge_at: null }).eq("id", snap_id).in("state", ["viewed", "sent"]);
          }
        }
      }
      const { error } = await admin.from("social_reports").insert({ reporter: me, target: other.id, target_name: other.username, reason, note: clean(b.note, 300), message_id, message_body, snap_id });
      if (error) throw error;
      return json({ ok: true });
    }

    case "social-prefs": {
      const patch: Record<string, unknown> = {};
      if (typeof b.find === "boolean") patch.social_find = b.find;
      if (DM.includes(b.dm)) patch.social_dm = b.dm;
      if (typeof b.online === "boolean") patch.social_online = b.online;
      if (Object.keys(patch).length) await admin.from("profiles").update(patch).eq("id", me);
      const { data: p } = await admin.from("profiles").select("social_find, social_dm, social_online").eq("id", me).single();
      return json({ prefs: { find: p!.social_find, dm: p!.social_dm, online: p!.social_online } });
    }

    // ---- friends: requests you send, which the other player accepts or declines ----
    case "friends": {
      const { mine, theirs } = await blocks();
      const rows = (await myFriendRows()).filter((r) => !mine.has(r.other) && !theirs.has(r.other));
      const { data: ps } = rows.length ? await admin.from("profiles").select("id, username, display_name, last_seen, social_online").in("id", rows.map((r) => r.other)) : { data: [] };
      const P = new Map((ps || []).map((p) => [p.id, p])), now = Date.now();
      // online only for friends; a request shows who and when, nothing more
      const user = (r: any, live: boolean) => {
        const p = P.get(r.other); if (!p) return null;
        const u: Record<string, unknown> = { username: p.username, display_name: p.display_name, at: r.responded_at || r.created_at };
        if (live) { const seen = p.social_online && p.last_seen ? p.last_seen : null; u.online = !!seen && now - Date.parse(seen) < ONLINE_MS; u.last_seen = seen; }
        return u;
      };
      const pick = (f: (r: any) => boolean, live = false) => rows.filter(f).map((r) => user(r, live)).filter(Boolean) as any[];
      const friends = pick((r) => r.status === "accepted", true)
        .sort((a, z) => (+z.online - +a.online) || String(z.last_seen || "").localeCompare(String(a.last_seen || "")) || a.username.localeCompare(z.username));
      const byNew = (a: any, z: any) => String(z.at).localeCompare(String(a.at));
      return json({ friends, incoming: pick((r) => r.status === "pending" && r.requester !== me).sort(byNew), outgoing: pick((r) => r.status === "pending" && r.requester === me).sort(byNew) });
    }

    case "friend-request": {
      const other = await byName(b.user);
      if (!other || other.id === me) return fail(other ? "You can’t add yourself." : "There’s no Ludo player with that username.", other ? 400 : 404);
      const r = await friendRow(other.id), p = pair(me, other.id), now = new Date().toISOString();
      if (r?.status === "accepted") return json({ state: "friends" });
      if (r?.status === "pending" && r.requester === me) return json({ state: "requested" });
      const why = await canFriend(other);
      if (r?.status === "pending") {   // they already asked: asking back accepts it (a block in between ends it)
        if (why && why !== "This player isn’t taking friend requests." && !why.startsWith("This player only")) return fail(why, 403);
        await admin.from("social_friends").update({ status: "accepted", responded_at: now }).eq("lo", p.lo).eq("hi", p.hi).eq("status", "pending");
        await nudge(other.id, "friend");
        return json({ state: "friends" });
      }
      if (why) return fail(why, 403);
      const m = await muted(); if (m) return fail(mutedMsg(m), 403);
      if (r?.status === "declined" && r.requester === me && Date.now() - Date.parse(r.responded_at || r.created_at) < DECLINE_DAYS * 864e5)
        return fail("You can’t send this player another request yet.", 429);
      if (!(await rate("friend-day"))) return fail("You’ve sent a lot of friend requests today. Try again tomorrow.", 429);
      const { error } = await admin.from("social_friends").upsert({ ...p, requester: me, status: "pending", created_at: now, responded_at: null });
      if (error) throw error;
      await nudge(other.id, "friend");
      return json({ state: "requested" });
    }

    case "friend-respond": {
      const other = await byName(b.user);
      if (!other || other.id === me) return fail("There’s no Ludo player with that username.", 404);
      const r = await friendRow(other.id), p = pair(me, other.id);
      if (!r || r.status !== "pending" || r.requester !== other.id) return fail("That request isn’t waiting anymore.", 409);
      const accept = b.accept === true;
      if (accept) {
        const { mine, theirs } = await blocks();
        if (mine.has(other.id) || theirs.has(other.id)) return fail("You can’t add this player.", 403);
      }
      await admin.from("social_friends").update({ status: accept ? "accepted" : "declined", responded_at: new Date().toISOString() }).eq("lo", p.lo).eq("hi", p.hi).eq("status", "pending");
      if (accept) await nudge(other.id, "friend");   // a decline isn't announced
      return json({ state: accept ? "friends" : null });
    }

    // remove a friend, or take back a request you sent (a request you received is declined)
    case "friend-remove": {
      const other = await byName(b.user);
      if (!other || other.id === me) return fail("There’s no Ludo player with that username.", 404);
      const r = await friendRow(other.id), p = pair(me, other.id);
      if (r && (r.status === "accepted" || (r.status === "pending" && r.requester === me))) await admin.from("social_friends").delete().eq("lo", p.lo).eq("hi", p.hi);
      else if (r && r.status === "pending") await admin.from("social_friends").update({ status: "declined", responded_at: new Date().toISOString() }).eq("lo", p.lo).eq("hi", p.hi);
      return json({ state: null });
    }

    // ---- profile: stats, play time, friends (accepted friend requests) and who's online ----
    case "profile": {
      const now = new Date();
      await admin.from("profiles").update({ last_seen: now.toISOString() }).eq("id", me);
      const { mine, theirs } = await blocks();
      const [{ data: out }, { data: inn }, sent, snaps, saves, { data: play }, { data: p }] = await Promise.all([
        admin.from("dm_messages").select("recipient").eq("sender", me).eq("removed", false).order("id", { ascending: false }).limit(1000),
        admin.from("dm_messages").select("sender").eq("recipient", me).eq("removed", false).order("id", { ascending: false }).limit(1000),
        admin.from("dm_messages").select("id", { count: "exact", head: true }).eq("sender", me),
        admin.from("snaps").select("id", { count: "exact", head: true }).eq("sender", me).neq("state", "pending"),
        admin.from("saves").select("slot", { count: "exact", head: true }).eq("user_id", me),
        admin.from("playtime").select("game, seconds, plays, last_played").eq("user_id", me).order("last_played", { ascending: false }).limit(50),
        admin.from("profiles").select("created_at, social_online").eq("id", me).single(),
      ]);
      const to = new Set((out || []).map((r) => r.recipient)), from = new Set((inn || []).map((r) => r.sender));
      const ids = (await myFriendRows()).filter((r) => r.status === "accepted" && !mine.has(r.other) && !theirs.has(r.other)).map((r) => r.other).slice(0, 100);
      const { data: fr } = ids.length ? await admin.from("profiles").select("username, display_name, last_seen, social_online").in("id", ids) : { data: [] };
      const friends = (fr || []).map((f) => {
        const seen = f.social_online && f.last_seen ? f.last_seen : null;
        return { username: f.username, display_name: f.display_name, online: !!seen && now.getTime() - new Date(seen).getTime() < ONLINE_MS, last_seen: seen };
      }).sort((a, b) => (+b.online - +a.online) || String(b.last_seen || "").localeCompare(String(a.last_seen || "")) || a.username.localeCompare(b.username));
      return json({
        since: p?.created_at || null,
        prefs: { online: p?.social_online ?? true },
        stats: { messages: sent.count || 0, snaps: snaps.count || 0, saves: saves.count || 0, friends: friends.length, chats: new Set([...to, ...from]).size },
        games: play || [],
        friends,
      });
    }

    // ---- play time: the shell reports seconds played (each report clamped, rate-limited) ----
    case "played": {
      const game = String(b.game ?? "");
      if (!/^[a-z0-9-]{1,32}$/.test(game)) return fail("Bad game.");
      const secs = Math.max(0, Math.min(PLAY_MAX, Math.floor(Number(b.seconds) || 0)));
      if (!secs && !b.start) return json({ ok: true });
      if (!(await rate("play-min"))) return slow();
      await admin.rpc("ludo_playtime_add", { p_user: me, p_game: game, p_secs: secs, p_play: !!b.start });
      return json({ ok: true });
    }

    // ---- admins only (checked here against ludo_private.admins) ----
    case "mod-reports": case "mod-act": case "mod-snap": {
      if (!(await c.isAdmin())) return fail("Only Ludo admins can do that.", 403);
      if (action === "mod-snap") {
        const { data: r } = await admin.from("social_reports").select("snap_id").eq("id", Number(b.id)).maybeSingle();
        const { data: s } = r?.snap_id ? await admin.from("snaps").select("state").eq("id", r.snap_id).maybeSingle() : { data: null };
        if (!s || s.state !== "held") return fail("That image is no longer stored.", 410);
        const { data: su } = await admin.storage.from(BUCKET).createSignedUrl(r!.snap_id + ".jpg", 120);
        return json({ url: su?.signedUrl || null });
      }
      if (action === "mod-act") {
        const id = Number(b.id), act = String(b.act ?? "");
        const { data: r } = await admin.from("social_reports").select("*").eq("id", id).maybeSingle();
        if (!r) return fail("That report is gone.", 404);
        if (!["dismiss", "remove", "mute1", "mute7", "ban", "unmute"].includes(act)) return fail("Unknown action.");
        const MUTE: Record<string, number | null> = { mute1: 1, mute7: 7, ban: null };
        if (act === "remove" || act in MUTE) {
          if (r.message_id) await admin.from("dm_messages").update({ removed: true }).eq("id", r.message_id);
        }
        if (act in MUTE && r.target) {
          const d = MUTE[act];
          await admin.rpc("ludo_social_mute", { p_user: r.target, p_until: d == null ? null : new Date(Date.now() + d * 864e5).toISOString(), p_reason: `report ${id}: ${r.reason}`, p_by: me });
        }
        if (act === "unmute" && r.target) await admin.rpc("ludo_social_unmute", { p_user: r.target });
        if (act !== "unmute") {
          // a handled report no longer needs the image
          if (r.snap_id) { await admin.storage.from(BUCKET).remove([r.snap_id + ".jpg"]); await admin.from("snaps").update({ state: "gone" }).eq("id", r.snap_id).eq("state", "held"); }
          await admin.from("social_reports").update({ status: act === "dismiss" ? "dismissed" : "actioned", action: act, handled_by: me, handled_at: new Date().toISOString() }).eq("id", id);
        }
      }
      const status = b.status === "closed" ? ["dismissed", "actioned"] : ["open"];
      const { data: list } = await admin.from("social_reports").select("id, reporter, target, target_name, reason, note, message_body, snap_id, status, action, created_at")
        .in("status", status).order("created_at", { ascending: status[0] !== "open" ? false : true }).limit(50);
      const nm = await names((list || []).flatMap((r) => [r.reporter, r.target].filter(Boolean)));
      const tIds = [...new Set((list || []).map((r) => r.target).filter(Boolean))];
      const counts = new Map<string, number>();
      if (tIds.length) {
        const { data: all } = await admin.from("social_reports").select("target").in("target", tIds);
        (all || []).forEach((x) => counts.set(x.target, (counts.get(x.target) || 0) + 1));
      }
      const mutes = new Map<string, string | null>();
      for (const t of tIds) { const { data: u } = await admin.rpc("ludo_social_ban", { p_user: t }); if (u) mutes.set(t, u); }
      return json({ reports: (list || []).map((r) => ({
        id: r.id, reason: r.reason, note: r.note, message: r.message_body, has_snap: !!r.snap_id, status: r.status, action: r.action, at: r.created_at,
        reporter: nm.get(r.reporter)?.username || "(deleted)", target: nm.get(r.target)?.username || r.target_name + " (deleted)",
        target_reports: counts.get(r.target) || 1, target_muted: mutes.get(r.target) || null,
      })) });
    }
  }
  return fail("Unknown action");
}
