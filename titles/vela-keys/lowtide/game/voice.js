import { speakMouth, stopMouth } from "./speechpose.js?v=dev";
/* Voices: eSpeak (vendor/mespeak, see its NOTICE), the classic formant synthesizer:
   clearer than the old S.A.M. but still plainly a machine. It renders in a worker
   (voice-worker.js) and plays through the game's voice bus, so lines fade and dull
   with distance and duck the street.

   Every person gets a voice built from who they are: one of eSpeak's male or female
   voice variants (a few get the starker Klatt voices, the old men sometimes the
   croak), a pitch from their sex and age, their own pace. How they feel changes it:
   scared is faster and higher, angry quicker and harder. And when it goes wrong
   they scream in that same voice: a raw, high, stretched-out shout pushed into
   distortion with a shake on it. Only the people of the street talk; Hollis's own
   lines and the death screen stay as text. */
const cache = new WeakMap();
const R = Math.random, pick = (L) => L[(R() * L.length) | 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
const MALE = ["m1", "m2", "m3", "m4", "m5", "m6"], FEMALE = ["f1", "f2", "f3", "f4", "f5"], ROBOT = ["klatt", "klatt2", "klatt3"];
const SCREAMS = ["AAAAAAAAAAAH!", "AAAAAAHHHH!", "NOOOOOOOOO!", "HELP! HEEELP!", "AAAAH! NO! NO!", "OH GOD! AAAAAAH!", "AAAAAAAAAAAAAAH!", "NOOO! PLEASE!"];

// a person's base voice, fixed for them. eSpeak pitch: 0-99; speed: words per minute
function settingsFor(v) {
  let s = cache.get(v);
  if (!s) {
    const f = !!v.female, age = v.age || 35, old = Math.max(0, (age - 45) / 35), k = v.pitch || 1;
    const variant = R() < 0.22 ? pick(ROBOT) + (f ? "" : "") : f ? pick(FEMALE) : old > 0.5 && R() < 0.5 ? "croak" : pick(MALE);
    s = { variant, female: f,
      pitch: (f ? 52 + R() * 22 : 28 + R() * 22) * k - old * 10 + (variant.startsWith("klatt") && f ? 18 : 0),
      speed: 168 + R() * 26 - old * 30 };
    cache.set(v, s);
  }
  return s;
}
const MOOD = { calm: { pitch: 0, speed: 0, amp: 100 }, scared: { pitch: 18, speed: 38, amp: 130 }, angry: { pitch: -4, speed: 22, amp: 145 } };
const clean = (t) => t.replace(/[‘’]/g, "'").replace(/[^A-Za-z0-9 .,?!'-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 220);

export function makeVoice(sfx) {
  let worker = null, seq = 0, inFlight = null, pendingSpeech = null, pendingScream = null;
  let lastSpeakAt = 0, lastScreamAt = 0, respawnT = 0, watchTimer = null;

  function spawnWorker() {
    if (worker) { try { worker.terminate(); } catch (_) {} worker = null; }
    clearTimeout(watchTimer); watchTimer = null;
    inFlight = null;
    try {
      worker = new Worker(new URL("./voice-worker.js?v=dev", import.meta.url), { type: "module" });
      worker.onmessage = (e) => {
        clearTimeout(watchTimer); watchTimer = null;
        const job = inFlight;
        inFlight = null;
        if (job && !job.cancelled && e.data && e.data.id === job.id && e.data.pcm) {
          try { job.done(e.data.pcm, e.data.rate); } catch (_) {}
        }
        pump();
      };
      worker.onerror = (e) => {
        console.warn("Offshore: voice worker error — respawning", e.message || e);
        scheduleRespawn();
      };
    } catch (e) {
      console.warn("Offshore: voices unavailable", e);
      worker = null;
    }
  }

  function scheduleRespawn() {
    if (worker) { try { worker.terminate(); } catch (_) {} worker = null; }
    clearTimeout(watchTimer); watchTimer = null;
    inFlight = null;
    const now = performance.now();
    if (now < respawnT) return;
    respawnT = now + 800;
    setTimeout(() => { spawnWorker(); pump(); }, 350);
  }

  function pump() {
    if (!worker || inFlight) return;
    // Always prioritize speech over background screams; drop stale jobs (> 1.4 s old)
    const now = performance.now();
    if (pendingSpeech && now - pendingSpeech.at > 1600) pendingSpeech = null;
    if (pendingScream && now - pendingScream.at > 900) pendingScream = null;
    const next = pendingSpeech || pendingScream;
    if (!next) return;
    if (next === pendingSpeech) pendingSpeech = null; else pendingScream = null;
    const id = ++seq;
    inFlight = { id, done: next.done, speaker: next.speaker || null, cancelled: false };
    try {
      worker.postMessage({ id, text: next.text, opt: next.opt });
      // Watchdog: if eSpeak ever stalls/OOMs under 5-star chaos, respawn cleanly instead of dying permanently
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => {
        console.warn("Offshore: voice worker stalled — respawning");
        scheduleRespawn();
      }, 3500);
    } catch (_) {
      scheduleRespawn();
    }
  }

  spawnWorker();

  const enqueue = (kind, text, opt, prio, dist, done, speaker = null) => {
    if (!worker) spawnWorker();
    if (!worker) return;
    const job = { text, opt, prio, dist, at: performance.now(), done, speaker };
    if (kind === "speech") {
      // Keep the highest-priority or closest pending speech line (never build up an unbounded queue!)
      if (!pendingSpeech || prio > pendingSpeech.prio || (prio === pendingSpeech.prio && dist < pendingSpeech.dist)) {
        pendingSpeech = job;
      }
    } else {
      if (!pendingScream || dist < pendingScream.dist) pendingScream = job;
    }
    pump();
  };

  return {
    // text in person v's voice (v: { female, pitch, age }), heard from dist metres; mood: calm | scared | angry
    // opt.pa: a police broadcast; opt.priority: player/interior direct dialogue; opt.pan: stereo pan (-1..1); opt.onPlay: fires only if audio actually plays
    speak(text, v, dist = 0, mood = "calm", opt) {
      const isPa = !!(opt && opt.pa), isPrio = isPa || !!(opt && opt.priority);
      const onPlay = opt && typeof opt.onPlay === "function" ? opt.onPlay : null;
      const speaker = (opt && opt.speaker) || null;
      if (!text || !v || (!isPa && dist > 42)) return;
      if (!sfx || !sfx.pcm) { if (onPlay) onPlay(); return; }
      const now = performance.now();
      // Prevent ambient speech spam; priority & PA lines always get through
      if (!isPrio && now - lastSpeakAt < 450) return;
      // Don't start rendering a new ambient line if speech is already actively playing
      if (!isPrio && sfx.speechBusy && sfx.speechBusy(dist)) return;
      lastSpeakAt = now;
      const b = settingsFor(v), m = MOOD[mood] || MOOD.calm, line = clean(text); if (!line) return;
      const pan = (opt && typeof opt.pan === "number") ? opt.pan : 0;
      const prio = isPa ? 3 : isPrio ? 2 : 1;
      enqueue("speech", line,
        { variant: b.variant, pitch: clamp(b.pitch + m.pitch, 0, 99), speed: clamp(b.speed + m.speed - (isPa ? 25 : 0), 80, 320), amplitude: m.amp, wordgap: mood === "calm" ? 1 : 0 },
        prio, dist,
        (pcm, rate) => {
          if (speaker && (speaker.dead || speaker.incap || speaker.down > 0)) return;
          const played = sfx.pcm(pcm, rate, mood === "calm" ? 0.88 : 1.0, dist, pan, opt);
          if (played && onPlay) onPlay();
          if (played && speaker && dist < 14) speakMouth(speaker,pcm,rate,performance.now());
        }, speaker);
    },
    cancelSpeaker(speaker) {
      if (!speaker) return;
      stopMouth(speaker);
      if (pendingSpeech && pendingSpeech.speaker === speaker) pendingSpeech = null;
      if (pendingScream && pendingScream.speaker === speaker) pendingScream = null;
      if (inFlight && inFlight.speaker === speaker) inFlight.cancelled = true;
      if (sfx && sfx.stopSpeaker) sfx.stopSpeaker(speaker);
    },
    // a scream in their own voice: high, fast, stretched, distorted and shaking
    scream(v, dist = 0, pan = 0) {
      if (!sfx || !sfx.pcm || !v || dist > 75) return;
      const now = performance.now();
      if (now - lastScreamAt < 420) return;
      lastScreamAt = now;
      const b = settingsFor(v);
      enqueue("scream", pick(SCREAMS),
        { variant: b.variant, pitch: clamp(85 + R() * 14, 0, 99), speed: clamp(230 + R() * 90, 80, 380), amplitude: 185 },
        0, dist,
        (pcm, rate) => sfx.pcm(pcm, rate * (b.female ? 1.12 : 1.05) * (0.96 + R() * 0.08), 0.85, dist, pan, { scream: true }));
    },
    // an automated line over the police radio (the bank's alarm company): a flat machine voice, band-limited, squelched
    speakRobot(text, opt) {
      const onPlay = opt && typeof opt.onPlay === "function" ? opt.onPlay : null, line = clean(text);
      if (!line) return;
      if (!sfx || !sfx.pcm) { if (onPlay) onPlay(); return; }
      enqueue("speech", line, { variant: "klatt3", pitch: 38, speed: 150, amplitude: 160, wordgap: 2 }, 4, 0,
        (pcm, rate) => { const played = sfx.pcm(pcm, rate, 1.0, 0, 0, { radio: true }); if (played && onPlay) onPlay(); });
    },
    // Hospital overhead PA system: stark metallic announcer voice, cached so repeats play instantly
    speakHospitalPa(text, opt) {
      const onPlay = opt && typeof opt.onPlay === "function" ? opt.onPlay : null;
      const line = clean(text);
      if (!line) return;
      if (!sfx || !sfx.pcm) { if (onPlay) onPlay(); return; }
      const paCache = this._paCache || (this._paCache = new Map());
      const cached = paCache.get(line);
      if (cached) {
        const played = sfx.pcm(cached.pcm, cached.rate, 1.0, 0, 0, { hospitalPa: true });
        if (played && onPlay) onPlay();
        return;
      }
      enqueue("speech", line,
        { variant: "klatt2", pitch: 44, speed: 126, amplitude: 175, wordgap: 3 },
        4, 0,
        (pcm, rate) => {
          paCache.set(line, { pcm, rate });
          if (opt && typeof opt.stillActive === "function" && !opt.stillActive()) return;
          const played = sfx.pcm(pcm, rate, 1.0, 0, 0, { hospitalPa: true });
          if (played && onPlay) onPlay();
        });
    },
    // Creepy psychological hallucination voice: slow, hollow/raspy eSpeak routed through the haunted whisper bus
    speakHallucination(text, opt) {
      const line = clean(text);
      if (!line || !sfx || !sfx.pcm) return false;
      const depth = Math.max(0, Math.min(1, (opt && opt.depth) || 0.5));
      const pan = (opt && typeof opt.pan === "number") ? opt.pan : (R() * 1.4 - 0.7);
      const onPlay = opt && typeof opt.onPlay === "function" ? opt.onPlay : null;
      const ghostlyFemale = R() < 0.44;
      const variant = ghostlyFemale ? pick(["f2", "f4", "klatt"]) : pick(["croak", "m1", "m3", "klatt2"]);
      const pitch = ghostlyFemale ? clamp(66 + R() * 18 - depth * 8, 10, 95) : clamp(12 + R() * 20 - depth * 6, 4, 55);
      const speed = clamp(118 - depth * 22 + (R() - 0.5) * 18, 82, 138);
      enqueue("speech", line,
        { variant, pitch, speed, amplitude: 115, wordgap: 3 + ((R() * 3) | 0) },
        1, 0,
        (pcm, rate) => {
          const played = sfx.pcm(pcm, rate, 0.92 * ((opt && opt.vol) || 1), 0, pan, { hallucination: true, depth });
          if (played && onPlay) onPlay();
        });
      return true;
    }
  };
}
