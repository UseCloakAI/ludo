/* Short sidewalk scenes use existing walkers. Q (unarmed) focuses a speaker, E helps/positive and R heckles/negative.
   Keep destination ownership separate from the lifetime of the performer. */
import * as THREE from "three";

import { activityPeriod } from "../lge/scene.js?v=dev";
import { SIDE_STORIES } from "./streetstories.js?v=dev";

const ENC = {
  ...SIDE_STORIES,
  courier: {
    w: 1.6, districts: ["downtown","midtown","port"], label: "Deliver lunch (+$35)", prop: "cooler",
    near: ["Thirty-five bucks if you can get this lunch across town!", "My bike got towed. I chained it to a tow truck.", "It's a grilled cheese. Every minute counts."],
    reply: "I'll call ahead. Tell them the toothpick's holding the whole thing together.",
    heckle: "Go on, laugh. Tomorrow I'm chaining it to your car.", end: "Guess I'm having lunch."
  },
  clock: {
    w: 1.4, prop: "stopwatch", label: "Try the five-second challenge",
    near: ["Five bucks says you can't count five seconds without a watch.", "I'll say when to start. You tell me when to stop.", "Last guy counted out loud. In French. Still wrong."],
    heckle: "That's twelve seconds of my life I'm never getting back.", end: "Time's money, folks."
  },
  busker: {
    w: 1.2, prop: "guitar", night: 1.6, label: "Tip $3 for a verse",
    near: ["Three bucks for a love song. Five if you want it to rhyme.", "I play weddings, divorces and the ferry on alternate Tuesdays.", "Any requests? Please don't say silence."],
    reply: "You left me at the marina, you took the boat and the dog…",
    encore: "I still hear your voice in the fog. Mostly yelling, untie the boat!",
    heckle: "Folks, a round of applause for my former manager!", end: "Thank you, Vela Keys!"
  },
  audition: {
    w: 1.1, prop: "clapper", districts: ["pier","downtown"], label: "Read the other part",
    near: ["Quick, I need somebody to read the other part!", "It's a crime drama set in a laundromat.", "Your line is: Where were you during the spin cycle?"],
    reply: "Your honor, I was framed. Those aren't even my pants!",
    encore: "Perfect. Keep that confused look for the sequel.",
    heckle: "You're hired. That's exactly how my mother says it.", end: "Cut! We'll fix it in editing."
  },
  jar: {
    w: 1.2, day: 1.4, label: "Guess the jelly beans", prop: "jellyjar",
    near: ["Guess how many jelly beans are in here. Free guess. Ten bucks if you're right!", "Hint. There were fifty before the bus got stuck in traffic.", "I don't count the black ones. They're structural."],
    heckle: "Fine. You count them. I'll eat the evidence.", end: "New contest tomorrow. Smaller jar."
  },
  // someone down a storm drain, sure the police are coming for him
  drain: {
    w: 1.1, voice: true, districts: ["downtown", "port", "tideline", "midtown"], night: 1.35,
    far: ["Hey! Hey, you! Up here! ...Down here!", "Are the cops still out there? {Don't look at the grate, damn it!|Don't look at the grate!}", "Psst! Over here! The grate! The talking grate!"],
    near: ["Act natural. I'm not here. You're talking to a drain.", "I've been down here since Tuesday. Honestly? Better than my apartment.", "If a guy named Dale asks, I moved to Ohio.",
      "They can't arrest you in a storm drain. It's county water. Look it up.", "{Oh shit, is that a cop? Is that a cop?|Oh no, is that a cop? Is that a cop?}", "There's another guy down here. He's selling timeshares. Don't come down.",
      "Plan is, I wait for high tide and float out. That's always been the plan.", "You got a snack? Drop it in. Not a wet one."],
    end: "Okay, I'm gonna go. Through the pipe. Tell nobody about the pipe."
  },
  // pelicans are watching
  preacher: {
    w: 1, prop: "soapbox", districts: ["downtown", "pier", "port", "midtown"], label: "Agree",
    near: ["Wake up, Vela Keys! The pelicans report to the county!", "Why do they hover over the courthouse? Surveillance!", "The tide doesn't go out. They pull it. With a truck.",
      "That lighthouse is a cell tower wearing a hat.", "{I'm not crazy, I'm informed, dammit!|I'm not crazy, I'm informed!}", "Manatees don't blink. Think about that. Think about that!",
      "You! You've seen it too. I can tell by your face.", "Ask yourself who profits from low tide. Ask yourself!"],
    end: "Stay woke. Watch the birds."
  },
  // a man and his cooler, a nation of one
  cooler: {
    w: 0.9, prop: "cooler", districts: ["beach", "pier", "park", "tideline"], label: "Salute",
    near: ["Whoa. Nobody touches the cooler.", "This cooler is sovereign territory. It has its own flag. The flag's in the cooler.", "There's nothing in it. Don't worry about what's in it.",
      "{It's not a fucking bait cooler. It's a lifestyle.|It's not a bait cooler. It's a lifestyle.}", "I've got diplomatic relations with that bench.", "Keep walking, citizen of not-the-cooler."],
    end: "The cooler thanks you for your service."
  },
  // selling the weather
  hurricane: {
    w: 0.9, prop: "jar", districts: ["pier", "beach", "downtown", "tideline"], label: "Buy ($20)",
    near: ["Hurricane in a jar! Twenty bucks!", "It's a small one. Category half.", "Don't open it indoors. Learned that the hard way.", "Comes with a certificate. I made the certificate.",
      "{Fine. Fifteen. Final offer, you cheap bastard.|Fine. Fifteen. Final offer.}", "Last guy who bought one? Never seen again. Probably fine."],
    end: "Your loss. Storm's coming either way."
  },
  // a long feud with an iguana
  iguana: {
    w: 0.9, look: true, prop: "iguana", districts: ["park", "beach", "bellwether", "midtown"], label: "Cheer",
    near: ["Gerald! Get out from under there! I see your tail!", "That iguana took my sandwich and he knows it.", "{You think you're slick, Gerald? You're not slick!|You think you're clever, Gerald? You're not!}",
      "Don't look at me like that, Gerald. We had a deal.", "{I swear to God, Gerald, I'm calling animal control.|I swear, Gerald, I'm calling animal control.} ...I'm not. But I could.", "Third time this week. Third time."],
    end: "This isn't over, Gerald."
  },
  // the block's own mayor (self-appointed)
  mayor: {
    w: 0.8, prop: "podium", districts: ["downtown", "midtown", "tideline"], night: 1.5, label: "Compliment",
    near: ["Evening. Mayor of this block. Unelected. Beloved.", "Taxes on this corner are one compliment. Pay up.", "I'm declaring tonight a holiday. You're welcome.",
      "The parking here is my policy. It's a bad policy. I stand by it.", "{Get the hell out of my district. Kidding. Unless.|Get out of my district. Kidding. Unless.}", "Vote for me. There's no election. Vote anyway."],
    end: "The mayor has left the sidewalk."
  },
  // lost, and not getting less lost
  tourist: {
    w: 0.8, prop: "luggage", districts: ["beach", "pier", "downtown", "bellwether"], day: 1.4, label: "Give directions",
    near: ["Excuse me! Which way's the beach?", "Every way? Okay. That's a lot of beach.", "Is it normal for a man to be yelling at a pelican back there?", "We came for the boardwalk. Somebody said it washed away years ago.",
      "My husband went to find a bathroom an hour ago.", "{This place is fucking wild. I love it.|This place is wild. I love it.}"],
    end: "Okay. I'll just follow the seagulls."
  }
};

// Call and response from two walkers sharing a stretch of pavement.
const CHAT = [
  ["Did you get the deposit back on the boat?", "They want the boat back first."],
  ["That's my parking space.", "You sold your car in March.", "I still like the view."],
  ["Your dog got into the fish market again.", "He's got a tab. Mind your business."],
  ["How's the new apartment?", "At high tide it's a houseboat."],
  ["I saw your face on the side of a bus!", "Was it the dentist ad?", "It was the before picture."],
  ["What's the dress code at Club Velvet?", "Last time I went, apparently different shoes."],
  ["Two coffees, one sugar, right?", "Three sugars. I just got my rent increase."],
  ["Why's the ferry late?", "Captain's stuck in traffic.", "On what?"]
];

function available(pd) {
  return pd.h.group.visible && pd.w?.onLane && !pd.extra && !pd.npc && !pd.cop &&
    !pd.driver && !pd.inCar && !pd.dead && !pd.fear && !pd.free && !pd.gp &&
    !pd.st && !pd.rag && !pd.ko && !pd.incap && !(pd.down > 0) && !pd.calling &&
    !pd.encounter && !(pd.hands > 0) && !pd.stowedIn && !(pd.stagger > 0);
}

const GAP = [26, 58];   // seconds between encounters
const pick = (a) => a[(Math.random() * a.length) | 0];
const _propCache = Object.create(null);

export class Encounters {
  constructor({ scene, world, player, peds, say, getClock = null, hud = null, mental = null }) {
    this.scene = scene; this.world = world; this.player = player; this.peds = peds; this.say = say;
    this.chatT = 4;
    this.chatIndex = Math.floor(Math.random()*CHAT.length);
    this.getClock = getClock; this.hud = hud; this.mental = mental;
    this.wait = 10 + Math.random() * 12; this.cur = null; this.used = new Set();
    this._blips = []; this._blipPool = [{ x: 0, z: 0, interaction: true, kind: "" }, { x: 0, z: 0, interaction: true, kind: "" }];
  }
  // a fake speaker for a voice with nobody to see (the drain): borrows a voice from the crowd
  speaker(x, z) {
    const someone = this.peds && this.peds.peds && this.peds.peds.find((p) => p.voice && !p.cop);
    return { h: { group: { position: new THREE.Vector3(x, this.world.heightAt(x, z), z) } }, voice: someone ? someone.voice : { pitch: 0.9, age: 40 } };
  }
  pickKind() {
    const P = this.player.pos;
    const dist = this.world && this.world.districtAt ? this.world.districtAt(P.x, P.z) : "";
    const hr = this.getClock ? this.getClock() : 12;
    const local = Object.keys(ENC).filter(k=>!ENC[k].choices || ENC[k].districts.includes(dist));
    let ks = local.filter(k=>!this.used.has(k));
    if (!ks.length) {
      for (const k of local) this.used.delete(k);
      ks = local;
    }
    const isNight = hr >= 18 || hr < 6;
    let t = 0;
    const ws = ks.map((k) => {
      const E = ENC[k];
      let w = E.w;
      if (E.period === activityPeriod(hr)) w *= 3;
      if (E.districts && dist && E.districts.includes(dist)) w *= 1.8;
      if (isNight && E.night) w *= E.night;
      if (!isNight && E.day) w *= E.day;
      t += w;
      return w;
    });
    let r = Math.random() * t;
    for (let i = 0; i < ks.length; i++) { r -= ws[i]; if (r <= 0) return ks[i]; }
    return ks[0];
  }
  // a pavement point 18 to 40 m from the player, preferring the forward cone of travel
  spot() {
    const P = this.player.pos, lanes = this.world.lanes || [];
    const yaw = this.player.yaw || 0, fx = Math.sin(yaw), fz = Math.cos(yaw);
    let fallback = null;
    for (let tries = 0; tries < 45; tries++) {
      const l = lanes[(Math.random() * lanes.length) | 0]; if (!l || !l.pts || l.L < 6) continue;
      const q = l.pts[(Math.random() * l.pts.length) | 0];
      const dx = q.x - P.x, dz = q.z - P.z, d = Math.hypot(dx, dz);
      if (d <= 18 || d >= 40) continue;
      const dot = (dx * fx + dz * fz) / d;
      if (dot > 0.34) return { x: q.x, z: q.z };
      if (!fallback && d > 20) fallback = { x: q.x, z: q.z };
      if (tries >= 28 && fallback) return fallback;
    }
    return fallback;
  }
  chatter(dt, calm) {
    if (!calm) { this.chat = null; return; }
    if ((this.chatT -= dt) > 0) return;
    const P = this.player.pos;
    const distance = pd => pd.h.group.position.distanceTo(P);
    if (!this.chat) {
      this.chatT = 3;
      const nearby = (this.peds?.peds || []).filter(pd => available(pd) && distance(pd) < 13);
      for (const first of nearby) {
        const pos = first.h.group.position;
        const second = nearby.find(pd => {
          const d = pd.h.group.position.distanceTo(pos);
          return pd !== first && d > .85 && d < 4 && pd.w.onLane === first.w.onLane;
        });
        if (!second) continue;
        const lines = CHAT[this.chatIndex++ % CHAT.length];
        this.chat = { pair: [first, second], lines, i: 0 };
        for (const pd of this.chat.pair) {
          const other = pd === first ? second : first;
          const {x,z} = other.h.group.position;
          this.peds.stare(pd, x, z, lines.length*3.3);
        }
        break;
      }
    }
    if (!this.chat) return;
    const {pair, lines, i} = this.chat;
    if (pair.every(pd => available(pd) && distance(pd) < 17)) {
      const speaker = pair[i%2];
      this.say(lines[i], speaker, "calm");
      this.peds.react(speaker, i%2 ? "headShake" : "agree", 1.4);
      this.chatT = 3.3;
      if (++this.chat.i < lines.length) return;
    }
    this.chat = null;
    this.chatT = 12 + Math.random()*14;
  }

  walker() {
    const P = this.player.pos, yaw = this.player.yaw || 0;
    let best = null, score = -Infinity;
    for (const pd of this.peds?.peds || []) {
      if (!available(pd)) continue;
      const g = pd.h.group.position, dx = g.x-P.x, dz = g.z-P.z, d = Math.hypot(dx,dz);
      if (d < 12 || d > 34 || Math.abs(g.y-P.y) > 3) continue;
      const rank = (dx*Math.sin(yaw)+dz*Math.cos(yaw))/d - (d-12)/16 + Math.random()*.35;
      if (rank > score) { score = rank; best = pd; }
    }
    return best;
  }
  start() {
    const kind = this.pickKind(), E = ENC[kind];
    // Start with somebody already on screen or approaching, instead of rolling
    // a random lane across the entire island and hoping there's somebody there.
    const actor = E.voice ? null : this.walker();
    const at = E.voice ? this.spot() : actor?.h.group.position;
    if (!at) return false;
    const P = this.player.pos;
    const cur = { kind, E, t: 0, lineT: 1.5, holdT: 0, i: 0, farI: 0, x: at.x, z: at.z, pd: null, mesh: null, heard: false, gawkers: false, reacted: false };
    if (E.voice) {
      cur.pd = this.speaker(at.x, at.z);
      cur.mesh = getProp("grate"); cur.mesh.position.set(at.x, this.world.heightAt(at.x, at.z) + 0.012, at.z); cur.mesh.rotation.y = Math.random() * Math.PI; this.scene.add(cur.mesh);
    } else {
      const pd = actor;
      if (!pd) return false;
      const g = pd.h.group.position; if (Math.hypot(g.x - P.x, g.z - P.z) < 12) return false;
      cur.pd = pd; cur.x = g.x; cur.z = g.z; pd.encounter = kind;
      // something to look at for the iguana feud / lost dog: a point a few steps off
      const a = Math.random() * Math.PI * 2;
      let lx = g.x + Math.sin(a) * 2.6, lz = g.z + Math.cos(a) * 2.6;
      if (this.world.grid && this.world.grid.resolve) {
        const q = { x: lx, z: lz };
        this.world.grid.resolve(q, 0.35, 0.2, 1.0);
        lx = q.x; lz = q.z;
      }
      cur.lx = lx; cur.lz = lz;
      this.hold(cur, 1.2);
      if (E.prop) {
        cur.mesh = getProp(E.prop);
        const f = pd.h.group.rotation.y;
        const px = E.look ? cur.lx : g.x + Math.sin(f) * 0.65;
        const pz = E.look ? cur.lz : g.z + Math.cos(f) * 0.65;
        cur.mesh.position.set(px, this.world.heightAt(px, pz), pz);
        cur.mesh.rotation.y = E.look ? Math.atan2(g.x - px, g.z - pz) : f;
        this.scene.add(cur.mesh);
      }
    }
    this.used.add(kind); this.cur = cur; return true;
  }
  // keep the performer standing, turned to whoever they're talking to
  hold(cur, secs) {
    const pd = cur.pd, P = this.player.pos;
    const tx = cur.E.look ? cur.lx : P.x, tz = cur.E.look ? cur.lz : P.z;
    if (this.peds.stare) this.peds.stare(pd, tx, tz, secs); else pd.pause = Math.max(pd.pause || 0, secs);
  }
  // draw 1-2 nearby calm passersby to pause and watch the spectacle
  attractGawkers(cur) {
    if (!this.peds || !this.peds.peds || !this.peds.stare) return;
    let added = 0;
    for (const q of this.peds.peds) {
      if (added >= 2) break;
      if (q === cur.pd || q.dead || q.incap || q.ko || q.down > 0 || q.cop || q.fear || q.free || q.inCar || q.gp || q.encounter) continue;
      const gp = q.h && q.h.group && q.h.group.position;
      if (!gp) continue;
      const d = Math.hypot(gp.x - cur.x, gp.z - cur.z);
      if (d > 1.8 && d < 6.5) {
        this.peds.stare(q, cur.x, cur.z, 5.5 + Math.random() * 4);
        added++;
      }
    }
  }
  alternateLabel(pd) {
    if (!this.cur || this.cur.pd !== pd || this.cur.reacted) return null;
    return this.cur.guess ? "Guess 37" : this.cur.E.alternate;
  }
  promptLabel(pd) {
    if (pd && pd === this.fountain?.man) return "Ask for shampoo";
    if (!this.cur || this.cur.pd !== pd || this.cur.reacted) return null;
    if (this.cur.started != null) return "Stop the clock";
    if (this.cur.guess) return "Guess 42";
    return this.cur.E.label || null;
  }
  // Interactive Q (friendly/contextual) or E (heckle) from streetlife.js
  interact(pd, mode) {
    if (pd && pd === this.fountain?.man) return this.fountain.reply(mode);
    const cur = this.cur;
    if (!cur || cur.pd !== pd || cur.E.voice) return false;
    if (cur.reacted) return false;
    cur.heard = true;
    if (cur.E.choices) {
      const [line,amount] = cur.E.choices[mode === "taunt" ? 1 : 0];
      if (amount < 0 && this.hud.cash < -amount) {
        this.say("No worries. What's your other idea?",pd,"calm");
        return true;
      }
      cur.reacted = true;
      if (amount) this.hud.addCash(amount);
      this.peds.rememberFriendly?.(pd,90);
      this.say(line,pd,"calm");
      this.end(false);
      return true;
    }
    if (cur.guess) {
      const won = (mode === "taunt" ? 37 : 42) === cur.guess;
      if (won) this.hud.addCash(10);
      this.say(won ? "Dead on! Here's ten bucks. You a dentist?" : "Nope! It was " + cur.guess + ". Better luck next time.", pd, "calm");
      this.end(false);
      return true;
    }
    if (mode === "taunt") {
      const heckle = cur.E.heckle || {
        preacher: "You're one of the pelican people, aren't you?! Back off!",
        cooler: "That's an act of war against the cooler! Move along!",
        hurricane: "Fine! Enjoy regular weather, cheapskate!",
        iguana: "Don't encourage Gerald! He feeds on disrespect!",
        mayor: "I am revoking your sidewalk privileges immediately!",
        tourist: "Wow, the locals really are spicy here."
      }[cur.kind] || "Hey, mind your business!";
      this.say(heckle, pd, "angry");
      if (this.peds.react) this.peds.react(pd, "headShake", 1.5);
      cur.lineT = 3.5;
      cur.reacted = true;
      return true;
    }
    if (cur.kind === "clock") {
      if (cur.started == null) {
        cur.started = cur.t;
        this.hud.tip("Go! Press {E} again in five seconds. Stay focused with {Q}.", 2600);
        return true;
      }
      const elapsed = cur.t-cur.started, won = Math.abs(elapsed-5) <= .65;
      if (won) this.hud.addCash(5);
      this.hud.tip(elapsed.toFixed(2) + " seconds" + (won ? "   +$5" : ""), 3200);
      this.say(won ? "You're a human egg timer. Here's five." : "Close enough for the ferry. Not for me.", pd, "calm");
      this.end(false);
      return true;
    }
    if (cur.kind === "jar") {
      cur.guess = Math.random() < .5 ? 37 : 42;
      this.hud.tip("How many jelly beans?  {E} 42    {R} 37", 6500);
      return true;
    }
    if (cur.kind === "courier") {
      const P = this.player.pos;
      const doors = this.world.entrances.filter(e => {
        const d = Math.hypot(e.x-P.x,e.z-P.z);
        return e.name && d > 55 && d < 200;
      });
      if (!doors.length || this.hud.getDestination()) {
        this.hud.tip(doors.length ? "Clear your GPS destination to take this delivery." : "No nearby deliveries available.", 3000);
        return true;
      }
      const {x,z,name} = pick(doors);
      this.delivery = this.hud.setDestination({x,z,name,ok:true});
      this.hud.tip("Lunch run · Reach " + name + " for $35. Change GPS to cancel.", 5500);
    }
    if (cur.kind === "busker") {
      if (this.hud.cash < 3) { this.say("Come back on payday!", pd, "calm"); return true; }
      this.hud.addCash(-3);
      this.mental?.recordCharity?.();
    }
    cur.reacted = true;
    if (cur.E.reply) {
      this.say(cur.E.reply, pd, "calm");
      this.peds.rememberFriendly?.(pd, 120);
      this.peds.react?.(pd, "agree", 1.6);
      if (!cur.E.encore) this.end(false);
      else cur.lineT = 5;
      return true;
    }
    if (cur.kind === "hurricane") {
      if (this.hud && this.hud.cash >= 20) {
        this.hud.addCash(-20);
        if (this.hud.tip) this.hud.tip("Bought a 'Hurricane in a Jar' (-$20). It's warm tap water.", 3600);
        this.say("Sold! Keep it upright! Do NOT shake it indoors!", pd, "calm");
        if (this.mental && this.mental.recordCharity) this.mental.recordCharity();
        if (this.peds.rememberFriendly) this.peds.rememberFriendly(pd, 120);
        if (this.peds.react) this.peds.react(pd, "agree", 1.5);
        this.end(false);
        return true;
      }
      this.say("Twenty bucks, pal! No credit on Category Half!", pd, "calm");
      cur.reacted = false;
      return true;
    }
    if (cur.kind === "mayor") {
      this.say("A model citizen! I'm naming a parking meter after you. Tax paid!", pd, "calm");
      if (this.mental && this.mental.recordCharity) this.mental.recordCharity();
      if (this.peds.rememberFriendly) this.peds.rememberFriendly(pd, 120);
      if (this.peds.react) this.peds.react(pd, "agree", 1.6);
      cur.lineT = 5;
      return true;
    }
    if (cur.kind === "tourist") {
      this.say("Wait, straight down THAT street?! Bless you—we've been walking in circles!", pd, "calm");
      if (this.mental && this.mental.recordCharity) this.mental.recordCharity();
      if (this.peds.rememberFriendly) this.peds.rememberFriendly(pd, 120);
      if (this.peds.react) this.peds.react(pd, "agree", 1.6);
      cur.lineT = 4;
      return true;
    }
    if (cur.kind === "cooler") {
      this.say("Diplomatic immunity granted. Walk in peace, friend of the cooler.", pd, "calm");
      if (this.peds.rememberFriendly) this.peds.rememberFriendly(pd, 120);
      if (this.peds.react) this.peds.react(pd, "agree", 1.4);
      cur.lineT = 5;
      return true;
    }
    if (cur.kind === "preacher") {
      this.say("Finally! Somebody with eyes open! Watch the seagulls too—interns!", pd, "calm");
      if (this.peds.react) this.peds.react(pd, "agree", 1.5);
      cur.lineT = 4.5;
      return true;
    }
    if (cur.kind === "iguana") {
      this.say("See?! Even a stranger knows you're wrong, Gerald!", pd, "calm");
      if (this.peds.react) this.peds.react(pd, "agree", 1.4);
      cur.lineT = 4.5;
      return true;
    }
    return false;
  }
  end(farewell) {
    const cur = this.cur; if (!cur) return;
    if (farewell && cur.E.end && cur.heard) this.say(cur.E.end, cur.pd, "calm");
    if (cur.mesh) this.scene.remove(cur.mesh);
    if (cur.pd && !cur.E.voice) { cur.pd.encounter = null; cur.pd.stare = null; cur.pd.pause = 0; }
    this.cur = null; this.wait = GAP[0] + Math.random() * (GAP[1] - GAP[0]);
  }
  // calm: on foot, outdoors, not wanted, nothing else going on
  update(dt, calm) {
    this.chatter(dt, calm && !this.cur);
    if (this.delivery) {
      const P = this.player.pos, dest = this.delivery;
      if (this.hud.getDestination() && this.hud.getDestination() !== dest) this.delivery = null;
      else if (Math.hypot(P.x-dest.x, P.z-dest.z) < 18) {
        this.hud.clearDestination();
        this.delivery = null;
        this.hud.addCash(35);
        this.hud.tip("Lunch delivered · " + dest.name + "   +$35", 3800);
      }
      else if (!this.hud.getDestination()) this.delivery = null;
      return;
    }
    const cur = this.cur;
    if (!cur) { if (calm && !this.chat && (this.wait -= dt) <= 0) { if (!this.start()) this.wait = 6; } return; }
    cur.t += dt;
    if (cur.mesh && cur.mesh.userData && cur.mesh.userData.animate) cur.mesh.userData.animate(cur.t);
    const pd = cur.pd, P = this.player.pos;
    if (!cur.E.voice && (!pd.h.group.visible || pd.dead || pd.incap || pd.ko || pd.down > 0 || pd.fear || pd.free || pd.inCar || pd.gp || pd.hands > 0 || pd.calling || pd.stagger > 0)) { this.end(false); return; }
    const g = pd.h.group.position, d = Math.hypot(g.x - P.x, g.z - P.z);
    if (d > 48 || (!cur.heard && cur.t > 24) || cur.t > 100 || (cur.started != null && cur.t-cur.started > 14)) { this.end(false); return; }
    if (!cur.E.voice) {
      cur.holdT -= dt;
      if (cur.holdT <= 0) {
        cur.holdT = 0.4;
        this.hold(cur, d < 30 ? 1.2 : 0.7);
      }
      if (calm && d < 9 && !cur.hinted && cur.E.label) {
        cur.hinted = true;
        this.hud?.tip?.("Hold {Q} (unarmed) · {E} " + cur.E.label + "   {R} " + (cur.E.alternate || "Heckle"), 4300);
      }
      if (!cur.gawkers && d < 20) { cur.gawkers = true; this.attractGawkers(cur); }
    }
    if (!calm) return;
    cur.lineT -= dt;
    if (cur.lineT > 0) return;
    if (cur.reacted && cur.E.encore) {
      if (d < 16) this.say(cur.E.encore, pd, "calm");
      this.end(false);
      return;
    }
    if (cur.E.voice && cur.E.far && d > 9 && d < 26) {
      this.say(cur.E.far[cur.farI++ % cur.E.far.length], pd, "scared"); cur.heard = true; cur.lineT = 5 + Math.random() * 3;
    } else if (d <= (cur.E.voice ? 9 : 16)) {
      if (cur.i >= cur.E.near.length) { this.end(true); return; }
      this.say(cur.E.near[cur.i++], pd, cur.kind === "drain" ? "scared" : "calm"); cur.heard = true; cur.lineT = cur.E.choices ? 22 : 4.5 + Math.random() * 3;
      if (!cur.E.voice && this.peds.react && Math.random() < 0.5) this.peds.react(pd, pick(["agree", "headShake"]), 1.2);
    } else cur.lineT = 1;
  }
  // pooled zero-alloc minimap blips for active street interactions (distinct from witnesses & police)
  blips() {
    const out = this._blips; out.length = 0;
    let n = 0;
    const push = (x, z, kind) => {
      const b = this._blipPool[n] || (this._blipPool[n] = { x: 0, z: 0, interaction: true, kind: "" });
      b.x = x; b.z = z; b.kind = kind;
      out.push(b); n++;
    };
    const cur = this.cur;
    if (cur && !cur.reacted) {
      if (cur.E.voice) push(cur.x, cur.z, cur.kind);
      else if (cur.pd?.h?.group?.visible) {
        const p = cur.pd.h.group.position;
        push(p.x, p.z, cur.kind);
      }
    }
    const fman = this.fountain?.man;
    if (fman?.h?.group?.visible && !this.fountain.replied) {
      const p = fman.h.group.position;
      push(p.x, p.z, "fountain");
    }
    return out;
  }
}

/* ---------------- cached reusable props (zero GPU churn) ---------------- */
const _M = (c, o) => new THREE.MeshLambertMaterial(Object.assign({ color: c, flatShading: true }, o));
const _box = (w, h, d, m, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); k.position.set(x, y, z); return k; };
const _cyl = (rt, rb, h, s, m, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, s), m); k.position.set(x, y, z); return k; };
const _sph = (r, w, h, m, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(new THREE.SphereGeometry(r, w, h), m); k.position.set(x, y, z); return k; };

const PROP_BUILDERS = {
  grate, cooler, jar, jellyjar, iguana, dog, guitar, stopwatch, clapper, soapbox,
  podium, luggage, cart, tire, mat, kite, cleanup, easel, chess, pedestal,
  musicstand, cones, briefcase, flowers, laundry, table, flamingo, lifebuoy,
  net, coffee, crates, radio, tripod
};

function getProp(kind) {
  if (_propCache[kind]) return _propCache[kind];
  const fn = PROP_BUILDERS[kind] || jar;
  const mesh = fn();
  _propCache[kind] = mesh;
  return mesh;
}
function grate() {
  const g = new THREE.Group(), dark = new THREE.MeshLambertMaterial({ color: 0x0c0c0e, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const bar = _M(0x5a5c60);
  g.add(_box(0.9, 0.02, 0.5, dark));
  const slat = new THREE.BoxGeometry(0.06, 0.03, 0.46);
  for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(slat, bar); m.position.set(-0.39 + i * 0.13, 0.015, 0); g.add(m); }
  return g;
}
function cooler() {
  const g = new THREE.Group();
  g.add(_box(0.62, 0.36, 0.4, _M(0xe8ecef), 0, 0.18, 0));
  g.add(_box(0.64, 0.07, 0.42, _M(0x2a62a8), 0, 0.395, 0));
  g.add(_box(0.16, 0.1, 0.01, _M(0xd8a428), 0.22, 0.62, 0));
  g.add(_box(0.012, 0.25, 0.012, _M(0x3a3a3a), 0.14, 0.555, 0));
  return g;
}
function jar() {
  const g = new THREE.Group();
  g.add(_box(0.5, 0.32, 0.36, _M(0x8a6a44), 0, 0.16, 0));
  g.add(_cyl(0.08, 0.08, 0.2, 10, _M(0x9fb8c8, { transparent: true, opacity: 0.55, depthWrite: false }), 0, 0.43, 0));
  g.add(_cyl(0.05, 0.02, 0.14, 8, _M(0x5a6a78), 0, 0.43, 0));
  g.add(_cyl(0.085, 0.085, 0.03, 10, _M(0xc0a040), 0, 0.545, 0));
  return g;
}
function jellyjar() {
  const g = new THREE.Group();
  g.add(_box(0.48, 0.32, 0.36, _M(0x8a6a44), 0, 0.16, 0));
  g.add(_cyl(0.095, 0.095, 0.22, 10, _M(0xd8eef8, { transparent: true, opacity: 0.48, depthWrite: false }), 0, 0.43, 0));
  g.add(_cyl(0.1, 0.1, 0.03, 10, _M(0xc83a32), 0, 0.555, 0));
  const cols = [0xe84855, 0xf9dc5c, 0x3bb273, 0x3b8ea5, 0xf18f01, 0x9b5de5];
  const bg = new THREE.SphereGeometry(0.024, 5, 4);
  for (let i = 0; i < 14; i++) {
    const a = i * 2.399, r = (i % 3) * 0.026, m = new THREE.Mesh(bg, _M(cols[i % cols.length]));
    m.position.set(Math.cos(a) * r, 0.35 + ((i / 5) | 0) * 0.048, Math.sin(a) * r);
    g.add(m);
  }
  return g;
}
function iguana() {
  // Gerald the green iguana + the stolen sandwich sitting by his claws
  const g = new THREE.Group();
  const green = _M(0x3f8f3b), dark = _M(0x255a27), lime = _M(0x6db34a), belly = _M(0x95b968), eyeM = _M(0xe6b830), pupM = _M(0x111214);
  const body = new THREE.Group(); body.position.y = 0.11; g.add(body);
  // scaly torso
  const torso = _cyl(0.068, 0.056, 0.34, 7, green); torso.rotation.x = Math.PI / 2; torso.scale.set(1.05, 1, 0.78); body.add(torso);
  const bel = _sph(0.06, 7, 5, belly, 0, -0.025, 0); bel.scale.set(1, 0.55, 2.3); body.add(bel);
  // dorsal crest spines along the spine
  const spGeo = new THREE.ConeGeometry(0.012, 0.042, 4);
  for (let i = 0; i < 8; i++) {
    const sp = new THREE.Mesh(spGeo, lime);
    sp.position.set(0, 0.062 - i * 0.002, 0.14 - i * 0.042);
    sp.rotation.x = -0.25;
    body.add(sp);
  }
  // head + snout + dewlap + amber eyes
  const head = new THREE.Group(); head.position.set(0, 0.025, 0.19); body.add(head);
  const skull = _sph(0.055, 7, 5, green, 0, 0.01, 0.04); skull.scale.set(0.88, 0.76, 1.35); head.add(skull);
  const dewlap = _box(0.014, 0.055, 0.075, lime, 0, -0.032, 0.03); dewlap.rotation.x = 0.25; head.add(dewlap);
  for (const s of [-1, 1]) {
    head.add(_sph(0.012, 6, 4, eyeM, s * 0.04, 0.024, 0.052));
    head.add(_sph(0.006, 5, 4, pupM, s * 0.045, 0.024, 0.058));
  }
  // four splayed reptilian legs
  for (const [sx, sz] of [[-1, 0.11], [1, 0.11], [-1, -0.11], [1, -0.11]]) {
    const up = _cyl(0.02, 0.016, 0.11, 5, dark, sx * 0.08, -0.02, sz); up.rotation.z = sx * 0.95; body.add(up);
    const lo = _cyl(0.015, 0.012, 0.09, 5, green, sx * 0.13, -0.065, sz + 0.01); lo.rotation.z = sx * 0.15; body.add(lo);
    body.add(_box(0.045, 0.012, 0.05, dark, sx * 0.14, -0.102, sz + 0.02));
  }
  // 2-segment striped tail (sways gently)
  const tail0 = new THREE.Group(); tail0.position.set(0, -0.005, -0.17); body.add(tail0);
  const t0 = _cyl(0.022, 0.042, 0.28, 6, green, 0, 0, -0.14); t0.rotation.x = Math.PI / 2; tail0.add(t0);
  for (let i = 0; i < 3; i++) { const b = _cyl(0.036 - i * 0.006, 0.038 - i * 0.006, 0.035, 6, dark, 0, 0, -0.06 - i * 0.08); b.rotation.x = Math.PI / 2; tail0.add(b); }
  const tail1 = new THREE.Group(); tail1.position.set(0, -0.01, -0.27); tail0.add(tail1);
  const t1 = _cyl(0.006, 0.022, 0.28, 5, dark, 0, 0, -0.14); t1.rotation.x = Math.PI / 2; tail1.add(t1);
  // stolen half-eaten sandwich right by Gerald's nose
  const sand = new THREE.Group(); sand.position.set(0.05, 0.02, 0.34); sand.rotation.y = 0.4;
  sand.add(_box(0.11, 0.016, 0.09, _M(0xdcb478), 0, 0, 0));
  sand.add(_box(0.1, 0.012, 0.08, _M(0x52a83c), 0, 0.014, 0));
  sand.add(_box(0.09, 0.01, 0.075, _M(0xd6453a), 0, 0.024, 0));
  sand.add(_box(0.11, 0.016, 0.09, _M(0xdcb478), 0, 0.036, 0));
  g.add(sand);
  g.userData.animate = (t) => {
    head.rotation.x = Math.sin(t * 3.8) * 0.14 + Math.max(0, Math.sin(t * 1.1)) * 0.12;
    head.rotation.y = Math.sin(t * 1.7) * 0.22;
    tail0.rotation.y = Math.sin(t * 2.2) * 0.18;
    tail1.rotation.y = Math.sin(t * 2.2 - 0.8) * 0.28;
  };
  return g;
}
function dog() {
  // scruffy terrier for the lostdog side story
  const g = new THREE.Group(), fur = _M(0xb8864c), dark = _M(0x6b4a26), nose = _M(0x18181a), collar = _M(0xd43b3b);
  const body = new THREE.Group(); body.position.y = 0.24; g.add(body);
  body.add(_box(0.16, 0.15, 0.3, fur, 0, 0, 0));
  body.add(_cyl(0.068, 0.068, 0.03, 7, collar, 0, 0.03, 0.14));
  const head = new THREE.Group(); head.position.set(0, 0.1, 0.16); body.add(head);
  head.add(_box(0.12, 0.11, 0.13, fur, 0, 0.02, 0.02));
  head.add(_box(0.07, 0.06, 0.08, dark, 0, 0, 0.1));
  head.add(_sph(0.016, 5, 4, nose, 0, 0.015, 0.14));
  for (const s of [-1, 1]) {
    head.add(_box(0.025, 0.06, 0.04, dark, s * 0.06, 0.08, 0.01));
    head.add(_sph(0.01, 5, 4, nose, s * 0.032, 0.04, 0.085));
  }
  for (const [sx, sz] of [[-0.055, 0.1], [0.055, 0.1], [-0.055, -0.1], [0.055, -0.1]]) {
    body.add(_cyl(0.022, 0.018, 0.2, 5, fur, sx, -0.14, sz));
  }
  const tail = new THREE.Group(); tail.position.set(0, 0.06, -0.15); body.add(tail);
  const tm = _cyl(0.014, 0.02, 0.13, 5, dark, 0, 0.06, -0.02); tm.rotation.x = -0.35; tail.add(tm);
  g.userData.animate = (t) => {
    tail.rotation.z = Math.sin(t * 14) * 0.5;
    head.rotation.z = Math.sin(t * 2.1) * 0.14;
  };
  return g;
}
function guitar() {
  const g = new THREE.Group();
  // open black guitar case on ground with red velvet lining & coins
  g.add(_box(0.36, 0.08, 0.78, _M(0x1f1e22), 0, 0.04, 0));
  g.add(_box(0.3, 0.02, 0.72, _M(0x7c1c24), 0, 0.085, 0));
  const lid = _box(0.36, 0.05, 0.78, _M(0x1f1e22), -0.22, 0.24, 0); lid.rotation.z = 1.25; g.add(lid);
  g.add(_cyl(0.045, 0.045, 0.09, 8, _M(0xc4b080, { transparent: true, opacity: 0.65 }), 0.04, 0.13, 0.18));
  // acoustic guitar leaning beside the case
  const ax = new THREE.Group(); ax.position.set(0.28, 0.26, -0.05); ax.rotation.set(-0.22, -0.3, 0.12);
  ax.add(_cyl(0.14, 0.14, 0.07, 9, _M(0xc6823a), 0, 0, 0).rotateX(Math.PI / 2));
  ax.add(_cyl(0.045, 0.045, 0.075, 8, _M(0x2a1a10), 0, 0.02, 0).rotateX(Math.PI / 2));
  ax.add(_box(0.04, 0.42, 0.025, _M(0x5a341c), 0, 0.32, 0));
  g.add(ax);
  return g;
}
function stopwatch() {
  const g = new THREE.Group();
  g.add(_box(0.42, 0.42, 0.36, _M(0x7e5f3d), 0, 0.21, 0));
  const dial = _cyl(0.13, 0.13, 0.04, 12, _M(0xe6e4dc), 0, 0.54, 0); dial.rotation.x = Math.PI / 2; g.add(dial);
  const rim = _cyl(0.145, 0.145, 0.03, 12, _M(0xd4a438), 0, 0.54, -0.005); rim.rotation.x = Math.PI / 2; g.add(rim);
  g.add(_cyl(0.02, 0.02, 0.05, 6, _M(0xd4a438), 0, 0.69, 0));
  const hand = _box(0.015, 0.09, 0.01, _M(0xc8322a), 0, 0.57, 0.025); g.add(hand);
  g.userData.animate = (t) => { hand.rotation.z = -t * 1.25; };
  return g;
}
function clapper() {
  const g = new THREE.Group();
  g.add(_box(0.46, 0.36, 0.34, _M(0x6e5438), 0, 0.18, 0));
  g.add(_box(0.28, 0.22, 0.025, _M(0x1a1c20), -0.04, 0.47, 0));
  const bar = _box(0.28, 0.045, 0.028, _M(0xf0eee8), -0.04, 0.6, 0); bar.rotation.z = 0.22; g.add(bar);
  g.add(_box(0.18, 0.02, 0.24, _M(0xf2efe4), 0.12, 0.37, 0.02));
  return g;
}
function soapbox() {
  const g = new THREE.Group();
  g.add(_box(0.56, 0.28, 0.42, _M(0x9a7446), 0, 0.14, 0));
  g.add(_box(0.035, 1.18, 0.035, _M(0x6a4e2e), 0.22, 0.59, 0));
  g.add(_box(0.52, 0.34, 0.025, _M(0xe8dfc8), 0.22, 1.12, 0));
  g.add(_box(0.44, 0.06, 0.03, _M(0xb82e26), 0.22, 1.2, 0));
  g.add(_box(0.36, 0.04, 0.03, _M(0x1a1a1e), 0.22, 1.08, 0));
  return g;
}
function podium() {
  const g = new THREE.Group();
  g.add(_box(0.46, 0.92, 0.38, _M(0x5c3e26), 0, 0.46, 0));
  const top = _box(0.54, 0.05, 0.44, _M(0x785234), 0, 0.94, 0); top.rotation.x = 0.18; g.add(top);
  g.add(_box(0.34, 0.12, 0.02, _M(0xd4a438), 0, 0.7, 0.195));
  return g;
}
function luggage() {
  const g = new THREE.Group();
  g.add(_box(0.38, 0.54, 0.22, _M(0xc44838), 0, 0.29, 0));
  g.add(_box(0.18, 0.24, 0.025, _M(0x282a30), 0, 0.66, -0.06));
  const map = _box(0.24, 0.015, 0.18, _M(0xe6ddb8), 0.32, 0.01, 0.12); map.rotation.y = 0.5; g.add(map);
  return g;
}
function cart() {
  const g = new THREE.Group();
  g.add(_box(0.95, 0.72, 0.52, _M(0xd84c38), 0, 0.46, 0));
  g.add(_box(0.98, 0.05, 0.56, _M(0xd8dce0), 0, 0.84, 0));
  for (const sx of [-0.44, 0.44]) g.add(_cyl(0.02, 0.02, 0.85, 5, _M(0x90969c), sx, 1.26, -0.22));
  g.add(_box(1.06, 0.07, 0.66, _M(0xf2c94c), 0, 1.68, 0));
  for (const sx of [-0.32, 0.32]) g.add(_cyl(0.14, 0.14, 0.05, 8, _M(0x202226), sx, 0.14, 0).rotateZ(Math.PI / 2));
  return g;
}
function tire() {
  const g = new THREE.Group();
  const rw = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.09, 7, 12), _M(0x1e2024));
  rw.rotation.x = Math.PI / 2; rw.position.set(0, 0.09, 0); g.add(rw);
  g.add(_cyl(0.14, 0.14, 0.06, 8, _M(0xa8aeb4), 0, 0.09, 0));
  // red scissor jack beside it
  g.add(_box(0.28, 0.08, 0.09, _M(0xc8322a), 0.42, 0.04, 0.12));
  g.add(_box(0.12, 0.14, 0.06, _M(0xd84034), 0.42, 0.11, 0.12));
  return g;
}
function mat() {
  const g = new THREE.Group();
  g.add(_box(0.62, 0.02, 1.35, _M(0x3ba89c), 0, 0.01, 0));
  const roll = _cyl(0.07, 0.07, 0.62, 8, _M(0xd6689c), 0.48, 0.07, -0.1); roll.rotation.z = Math.PI / 2; g.add(roll);
  g.add(_cyl(0.035, 0.035, 0.18, 7, _M(0x54a0e8), -0.38, 0.09, 0.35));
  return g;
}
function kite() {
  const g = new THREE.Group();
  const body = new THREE.Group(); body.position.set(0, 0.55, 0); body.rotation.z = 0.2;
  const dm = _box(0.42, 0.42, 0.02, _M(0xf25c54), 0, 0, 0); dm.rotation.z = Math.PI / 4; body.add(dm);
  const dm2 = _box(0.24, 0.24, 0.024, _M(0xf9c74f), 0, 0, 0); dm2.rotation.z = Math.PI / 4; body.add(dm2);
  g.add(body);
  g.add(_cyl(0.012, 0.012, 0.55, 5, _M(0xd8d4c8), 0, 0.27, 0));
  g.add(_cyl(0.06, 0.06, 0.08, 8, _M(0x7c5838), 0.18, 0.04, 0.12));
  g.userData.animate = (t) => { body.rotation.y = Math.sin(t * 2.8) * 0.25; body.position.y = 0.55 + Math.sin(t * 3.4) * 0.04; };
  return g;
}
function cleanup() {
  const g = new THREE.Group();
  g.add(_cyl(0.18, 0.15, 0.42, 7, _M(0x2a7ab8), -0.22, 0.21, 0));
  g.add(_cyl(0.18, 0.15, 0.42, 7, _M(0x3a8c4a), 0.22, 0.21, 0));
  g.add(_cyl(0.035, 0.035, 0.14, 6, _M(0x48a858), -0.22, 0.44, 0.02));
  g.add(_cyl(0.03, 0.03, 0.11, 6, _M(0xd84238), 0.22, 0.44, -0.02));
  return g;
}
function easel() {
  const g = new THREE.Group();
  for (const [sx, rz] of [[-0.2, 0.14], [0.2, -0.14]]) { const l = _box(0.03, 1.05, 0.03, _M(0x7c5836), sx, 0.5, 0); l.rotation.z = rz; g.add(l); }
  const b = _box(0.03, 1.05, 0.03, _M(0x7c5836), 0, 0.5, -0.24); b.rotation.x = 0.35; g.add(b);
  g.add(_box(0.46, 0.34, 0.03, _M(0xf4a261), 0, 0.72, 0.06));
  g.add(_box(0.42, 0.12, 0.035, _M(0x2a6f97), 0, 0.62, 0.06));
  return g;
}
function chess() {
  const g = new THREE.Group();
  g.add(_cyl(0.04, 0.06, 0.68, 6, _M(0x4a4c50), 0, 0.34, 0));
  g.add(_box(0.62, 0.04, 0.62, _M(0x785636), 0, 0.7, 0));
  g.add(_box(0.46, 0.015, 0.46, _M(0xebe4d0), 0, 0.725, 0));
  for (let i = 0; i < 6; i++) {
    const x = -0.16 + (i % 3) * 0.15, z = i < 3 ? -0.12 : 0.12;
    g.add(_cyl(0.018, 0.025, 0.075, 6, _M(i < 3 ? 0xf2eee4 : 0x222428), x, 0.765, z));
  }
  return g;
}
function pedestal() {
  const g = new THREE.Group();
  g.add(_box(0.66, 0.24, 0.66, _M(0x9a9ea4), 0, 0.12, 0));
  g.add(_box(0.72, 0.05, 0.72, _M(0xb8bcc2), 0, 0.26, 0));
  g.add(_cyl(0.07, 0.06, 0.1, 8, _M(0xc4a448), 0.46, 0.05, 0.22));
  return g;
}
function musicstand() {
  const g = new THREE.Group();
  g.add(_cyl(0.016, 0.02, 0.96, 6, _M(0x202226), 0, 0.48, 0));
  g.add(_cyl(0.18, 0.2, 0.03, 6, _M(0x202226), 0, 0.015, 0));
  const desk = _box(0.44, 0.3, 0.025, _M(0x24262c), 0, 0.98, 0.04); desk.rotation.x = -0.45; g.add(desk);
  const sheet = _box(0.36, 0.24, 0.015, _M(0xf4f0e4), 0, 0.99, 0.06); sheet.rotation.x = -0.45; g.add(sheet);
  return g;
}
function cones() {
  const g = new THREE.Group(), orange = _M(0xf26419), white = _M(0xf4f4f0);
  for (const [x, z] of [[-0.28, 0], [0.28, 0.15]]) {
    g.add(_box(0.24, 0.03, 0.24, orange, x, 0.015, z));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.42, 7), orange).translateY(0.22).translateX(x).translateZ(z));
    g.add(_cyl(0.055, 0.068, 0.07, 7, white, x, 0.25, z));
  }
  return g;
}
function briefcase() {
  const g = new THREE.Group();
  g.add(_box(0.44, 0.32, 0.12, _M(0x5a3820), 0, 0.16, 0));
  g.add(_box(0.14, 0.05, 0.03, _M(0x3a2414), 0, 0.34, 0));
  for (const sx of [-0.12, 0.12]) g.add(_box(0.04, 0.03, 0.13, _M(0xd4a438), sx, 0.28, 0));
  return g;
}
function flowers() {
  const g = new THREE.Group();
  g.add(_cyl(0.16, 0.12, 0.32, 8, _M(0x4a7a52), 0, 0.16, 0));
  const cols = [0xf25c78, 0xf9dc5c, 0xff8fab, 0xfff1a8, 0xe63946];
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9, r = i === 0 ? 0 : 0.09;
    g.add(_sph(0.055, 6, 5, _M(cols[i % cols.length]), Math.cos(a) * r, 0.38 + (i % 2) * 0.05, Math.sin(a) * r));
  }
  g.add(_box(0.22, 0.07, 0.18, _M(0xb82434), 0.32, 0.035, 0.1));
  return g;
}
function laundry() {
  const g = new THREE.Group();
  g.add(_cyl(0.26, 0.2, 0.32, 8, _M(0xdce2e8), 0, 0.16, 0));
  for (const [x, y, z, c] of [[-0.08, 0.34, 0.04, 0xf48fb1], [0.09, 0.36, -0.04, 0xf06292], [0, 0.38, 0.06, 0xf8bbd0]]) {
    g.add(_sph(0.11, 6, 5, _M(c), x, y, z));
  }
  return g;
}
function table() {
  const g = new THREE.Group();
  g.add(_box(0.92, 0.05, 0.52, _M(0xeae6dc), 0, 0.72, 0));
  for (const [sx, sz] of [[-0.4, -0.2], [0.4, -0.2], [-0.4, 0.2], [0.4, 0.2]]) g.add(_cyl(0.02, 0.02, 0.72, 5, _M(0x5a5e64), sx, 0.36, sz));
  // pie & cookie tray
  g.add(_cyl(0.13, 0.11, 0.05, 9, _M(0xc88a42), -0.2, 0.77, 0));
  g.add(_box(0.28, 0.02, 0.2, _M(0xb4bcc4), 0.2, 0.755, 0));
  for (const [x, z] of [[0.14, -0.04], [0.24, 0.04], [0.22, -0.05]]) g.add(_cyl(0.03, 0.03, 0.015, 6, _M(0x9a6432), x, 0.775, z));
  return g;
}
function flamingo() {
  const g = new THREE.Group(), pink = _M(0xff6b9d), leg = _M(0xb8bec4), beak = _M(0x1a1c20);
  g.add(_cyl(0.008, 0.008, 0.46, 5, leg, -0.03, 0.23, 0));
  g.add(_cyl(0.008, 0.008, 0.46, 5, leg, 0.03, 0.23, 0));
  const bd = _sph(0.13, 8, 6, pink, 0, 0.52, 0); bd.scale.set(0.85, 0.75, 1.35); g.add(bd);
  g.add(_cyl(0.025, 0.032, 0.32, 6, pink, 0, 0.72, 0.1));
  g.add(_sph(0.045, 6, 5, pink, 0, 0.88, 0.12));
  const bk = _cyl(0.008, 0.024, 0.09, 5, beak, 0, 0.85, 0.18); bk.rotation.x = 1.2; g.add(bk);
  return g;
}
function lifebuoy() {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.07, 7, 12), _M(0xf2f0ea));
  ring.position.set(0, 0.48, 0); g.add(ring);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    g.add(_box(0.09, 0.14, 0.15, _M(0xd6362c), Math.cos(a) * 0.24, 0.48 + Math.sin(a) * 0.24, 0));
  }
  g.add(_box(0.05, 0.78, 0.05, _M(0x6e5438), 0, 0.39, -0.09));
  return g;
}
function net() {
  const g = new THREE.Group();
  g.add(_cyl(0.15, 0.12, 0.28, 8, _M(0x2e86ab), 0.18, 0.14, 0));
  const pole = _cyl(0.015, 0.015, 1.2, 5, _M(0x8a643c), -0.15, 0.58, 0); pole.rotation.z = -0.15; g.add(pole);
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.014, 5, 10), _M(0xb8c0c8));
  hoop.position.set(-0.24, 1.24, 0); g.add(hoop);
  return g;
}
function coffee() {
  const g = new THREE.Group();
  g.add(_box(0.46, 0.32, 0.36, _M(0x8a6a44), 0, 0.16, 0));
  g.add(_box(0.28, 0.06, 0.28, _M(0xb89668), 0, 0.35, 0));
  for (const [x, z] of [[-0.07, -0.07], [0.07, -0.07], [-0.07, 0.07], [0.07, 0.07]]) {
    g.add(_cyl(0.04, 0.032, 0.11, 7, _M(0xf2efe6), x, 0.41, z));
    g.add(_cyl(0.043, 0.043, 0.018, 7, _M(0x202226), x, 0.47, z));
  }
  return g;
}
function crates() {
  const g = new THREE.Group(), wood = _M(0x9c7648), wood2 = _M(0x826038);
  g.add(_box(0.46, 0.38, 0.42, wood, -0.12, 0.19, 0));
  g.add(_box(0.42, 0.34, 0.38, wood2, 0.24, 0.17, 0.1));
  g.add(_box(0.36, 0.3, 0.34, wood, 0.04, 0.52, 0.03));
  return g;
}
function radio() {
  const g = new THREE.Group();
  g.add(_box(0.46, 0.34, 0.34, _M(0x6e5438), 0, 0.17, 0));
  g.add(_box(0.28, 0.16, 0.18, _M(0x2a2e34), 0, 0.42, 0));
  g.add(_box(0.1, 0.06, 0.02, _M(0x48d888), -0.05, 0.43, 0.095));
  g.add(_cyl(0.008, 0.01, 0.56, 5, _M(0xb8c0c8), 0.1, 0.76, -0.04));
  return g;
}
function tripod() {
  const g = new THREE.Group(), metal = _M(0x2c3038);
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    const leg = _cyl(0.014, 0.012, 1.05, 5, metal, Math.sin(a) * 0.18, 0.48, Math.cos(a) * 0.18);
    leg.rotation.set(-Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32);
    g.add(leg);
  }
  const scope = _cyl(0.055, 0.04, 0.36, 8, _M(0x3a5a44), 0, 1.02, 0.04); scope.rotation.x = Math.PI / 2 - 0.18; g.add(scope);
  return g;
}

