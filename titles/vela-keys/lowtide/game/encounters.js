/* Short sidewalk scenes use existing walkers. G focuses a speaker, Q helps and E heckles.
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
    w: 1.4, label: "Try the five-second challenge",
    near: ["Five bucks says you can't count five seconds without a watch.", "I'll say when to start. You tell me when to stop.", "Last guy counted out loud. In French. Still wrong."],
    heckle: "That's twelve seconds of my life I'm never getting back.", end: "Time's money, folks."
  },
  busker: {
    w: 1.2, prop: "jar", night: 1.6, label: "Tip $3 for a verse",
    near: ["Three bucks for a love song. Five if you want it to rhyme.", "I play weddings, divorces and the ferry on alternate Tuesdays.", "Any requests? Please don't say silence."],
    reply: "You left me at the marina, you took the boat and the dog…",
    encore: "I still hear your voice in the fog. Mostly yelling, untie the boat!",
    heckle: "Folks, a round of applause for my former manager!", end: "Thank you, Vela Keys!"
  },
  audition: {
    w: 1.1, districts: ["pier","downtown"], label: "Read the other part",
    near: ["Quick, I need somebody to read the other part!", "It's a crime drama set in a laundromat.", "Your line is: Where were you during the spin cycle?"],
    reply: "Your honor, I was framed. Those aren't even my pants!",
    encore: "Perfect. Keep that confused look for the sequel.",
    heckle: "You're hired. That's exactly how my mother says it.", end: "Cut! We'll fix it in editing."
  },
  jar: {
    w: 1.2, day: 1.4, label: "Guess the jelly beans", prop: "jar",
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
    w: 1, districts: ["downtown", "pier", "port", "midtown"], label: "Agree",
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
    w: 0.9, look: true, districts: ["park", "beach", "bellwether", "midtown"], label: "Cheer",
    near: ["Gerald! Get out from under there! I see your tail!", "That iguana took my sandwich and he knows it.", "{You think you're slick, Gerald? You're not slick!|You think you're clever, Gerald? You're not!}",
      "Don't look at me like that, Gerald. We had a deal.", "{I swear to God, Gerald, I'm calling animal control.|I swear, Gerald, I'm calling animal control.} ...I'm not. But I could.", "Third time this week. Third time."],
    end: "This isn't over, Gerald."
  },
  // the block's own mayor (self-appointed)
  mayor: {
    w: 0.8, districts: ["downtown", "midtown", "tideline"], night: 1.5, label: "Compliment",
    near: ["Evening. Mayor of this block. Unelected. Beloved.", "Taxes on this corner are one compliment. Pay up.", "I'm declaring tonight a holiday. You're welcome.",
      "The parking here is my policy. It's a bad policy. I stand by it.", "{Get the hell out of my district. Kidding. Unless.|Get out of my district. Kidding. Unless.}", "Vote for me. There's no election. Vote anyway."],
    end: "The mayor has left the sidewalk."
  },
  // lost, and not getting less lost
  tourist: {
    w: 0.8, districts: ["beach", "pier", "downtown", "bellwether"], day: 1.4, label: "Give directions",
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
const _propCache = { grate: null, cooler: null, jar: null };

export class Encounters {
  constructor({ scene, world, player, peds, say, getClock = null, hud = null, mental = null }) {
    this.scene = scene; this.world = world; this.player = player; this.peds = peds; this.say = say;
    this.chatT = 4;
    this.chatIndex = Math.floor(Math.random()*CHAT.length);
    this.getClock = getClock; this.hud = hud; this.mental = mental;
    this.wait = 10 + Math.random() * 12; this.cur = null; this.used = new Set();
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
      // something to look at for the iguana feud: a point a few steps off
      const a = Math.random() * Math.PI * 2; cur.lx = g.x + Math.sin(a) * 3; cur.lz = g.z + Math.cos(a) * 3;
      this.hold(cur, 1.2);
      if (E.prop) { cur.mesh = getProp(E.prop); const f = pd.h.group.rotation.y; cur.mesh.position.set(g.x + Math.sin(f) * 0.6, this.world.heightAt(g.x, g.z), g.z + Math.cos(f) * 0.6); cur.mesh.rotation.y = f; this.scene.add(cur.mesh); }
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
        this.hud.tip("Go! Press {Q} again in five seconds. Stay focused with {G}.", 2600);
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
      this.hud.tip("How many jelly beans?  {Q} 42    {E} 37", 6500);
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
        this.hud?.tip?.("Hold {G} · {Q} " + cur.E.label + "   {E} " + (cur.E.alternate || "Heckle"), 4300);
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
}

/* ---------------- cached reusable props (zero GPU churn) ---------------- */
function getProp(kind) {
  if (_propCache[kind]) return _propCache[kind];
  const mesh = kind === "grate" ? grate() : kind === "cooler" ? cooler() : jar();
  _propCache[kind] = mesh;
  return mesh;
}
function grate() {
  const g = new THREE.Group(), dark = new THREE.MeshLambertMaterial({ color: 0x0c0c0e, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const bar = new THREE.MeshLambertMaterial({ color: 0x5a5c60 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.5), dark));
  const slat = new THREE.BoxGeometry(0.06, 0.03, 0.46);
  for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(slat, bar); m.position.set(-0.39 + i * 0.13, 0.015, 0); g.add(m); }
  return g;
}
function cooler() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.36, 0.4), new THREE.MeshLambertMaterial({ color: 0xe8ecef })); body.position.y = 0.18;
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.07, 0.42), new THREE.MeshLambertMaterial({ color: 0x2a62a8 })); lid.position.y = 0.395;
  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.01), new THREE.MeshLambertMaterial({ color: 0xd8a428 })); flag.position.set(0.22, 0.62, 0);
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.25, 0.012), new THREE.MeshLambertMaterial({ color: 0x3a3a3a })); pole.position.set(0.14, 0.555, 0);
  g.add(body, lid, flag, pole); return g;
}
function jar() {
  const g = new THREE.Group();
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.36), new THREE.MeshLambertMaterial({ color: 0x8a6a44 })); crate.position.y = 0.16;
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 10), new THREE.MeshLambertMaterial({ color: 0x9fb8c8, transparent: true, opacity: 0.55, depthWrite: false })); glass.position.y = 0.43;
  const swirl = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.02, 0.14, 8), new THREE.MeshLambertMaterial({ color: 0x5a6a78 })); swirl.position.y = 0.43;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 10), new THREE.MeshLambertMaterial({ color: 0xc0a040 })); cap.position.y = 0.545;
  g.add(crate, glass, swirl, cap); return g;
}
