/* Street encounters: now and then, while you're out on foot and the police aren't after you, something odd
   turns up near you on its own. A voice from a storm drain, someone preaching about pelicans, a man guarding a
   cooler like it's a country. Nothing is placed on the map ahead of time: every so often (a minute or two
   apart) one is picked, set up 20 to 40 m from you out of whoever's already walking about, and it plays out
   only if you go near. It talks while you're close, goes quiet when you leave, and clears itself when it's
   done or you're long gone. A spooked, hurt or dead performer ends it. Lines carry {rough|clean} wordings
   (see lang.js). All of it is original to Vela Keys.

   Cheap by design: no per-frame work while nothing is on (one countdown), one tiny mesh at most when it is. */
import * as THREE from "three";

const ENC = {
  // someone down a storm drain, sure the police are coming for him
  drain: {
    w: 1.1, voice: true,
    far: ["Hey! Hey, you! Up here! ...Down here!", "Are the cops still out there? {Don't look at the grate, damn it!|Don't look at the grate!}", "Psst! Over here! The grate! The talking grate!"],
    near: ["Act natural. I'm not here. You're talking to a drain.", "I've been down here since Tuesday. Honestly? Better than my apartment.", "If a guy named Dale asks, I moved to Ohio.",
      "They can't arrest you in a storm drain. It's county water. Look it up.", "{Oh shit, is that a cop? Is that a cop?|Oh no, is that a cop? Is that a cop?}", "There's another guy down here. He's selling timeshares. Don't come down.",
      "Plan is, I wait for high tide and float out. That's always been the plan.", "You got a snack? Drop it in. Not a wet one."],
    end: "Okay, I'm gonna go. Through the pipe. Tell nobody about the pipe."
  },
  // pelicans are watching
  preacher: {
    w: 1,
    near: ["Wake up, Vela Keys! The pelicans report to the county!", "Why do they hover over the courthouse? Surveillance!", "The tide doesn't go out. They pull it. With a truck.",
      "That lighthouse is a cell tower wearing a hat.", "{I'm not crazy, I'm informed, dammit!|I'm not crazy, I'm informed!}", "Manatees don't blink. Think about that. Think about that!",
      "You! You've seen it too. I can tell by your face.", "Ask yourself who profits from low tide. Ask yourself!"],
    end: "Stay woke. Watch the birds."
  },
  // a man and his cooler, a nation of one
  cooler: {
    w: 0.9, prop: "cooler",
    near: ["Whoa. Nobody touches the cooler.", "This cooler is sovereign territory. It has its own flag. The flag's in the cooler.", "There's nothing in it. Don't worry about what's in it.",
      "{It's not a fucking bait cooler. It's a lifestyle.|It's not a bait cooler. It's a lifestyle.}", "I've got diplomatic relations with that bench.", "Keep walking, citizen of not-the-cooler."],
    end: "The cooler thanks you for your service."
  },
  // selling the weather
  hurricane: {
    w: 0.9, prop: "jar",
    near: ["Hurricane in a jar! Twenty bucks!", "It's a small one. Category half.", "Don't open it indoors. Learned that the hard way.", "Comes with a certificate. I made the certificate.",
      "{Fine. Fifteen. Final offer, you cheap bastard.|Fine. Fifteen. Final offer.}", "Last guy who bought one? Never seen again. Probably fine."],
    end: "Your loss. Storm's coming either way."
  },
  // a long feud with an iguana
  iguana: {
    w: 0.9, look: true,
    near: ["Gerald! Get out from under there! I see your tail!", "That iguana took my sandwich and he knows it.", "{You think you're slick, Gerald? You're not slick!|You think you're clever, Gerald? You're not!}",
      "Don't look at me like that, Gerald. We had a deal.", "{I swear to God, Gerald, I'm calling animal control.|I swear, Gerald, I'm calling animal control.} ...I'm not. But I could.", "Third time this week. Third time."],
    end: "This isn't over, Gerald."
  },
  // the block's own mayor (self-appointed)
  mayor: {
    w: 0.8,
    near: ["Evening. Mayor of this block. Unelected. Beloved.", "Taxes on this corner are one compliment. Pay up.", "I'm declaring tonight a holiday. You're welcome.",
      "The parking here is my policy. It's a bad policy. I stand by it.", "{Get the hell out of my district. Kidding. Unless.|Get out of my district. Kidding. Unless.}", "Vote for me. There's no election. Vote anyway."],
    end: "The mayor has left the sidewalk."
  },
  // lost, and not getting less lost
  tourist: {
    w: 0.8,
    near: ["Excuse me! Which way's the beach?", "Every way? Okay. That's a lot of beach.", "Is it normal for a man to be yelling at a pelican back there?", "We came for the boardwalk. Somebody said it washed away years ago.",
      "My husband went to find a bathroom an hour ago.", "{This place is fucking wild. I love it.|This place is wild. I love it.}"],
    end: "Okay. I'll just follow the seagulls."
  }
};

const GAP = [60, 140];   // seconds between encounters
const pick = (a) => a[(Math.random() * a.length) | 0];

export class Encounters {
  constructor({ scene, world, player, peds, say }) {
    this.scene = scene; this.world = world; this.player = player; this.peds = peds; this.say = say;
    this.wait = 40 + Math.random() * 40; this.cur = null; this.used = new Set();
  }
  // a fake speaker for a voice with nobody to see (the drain): borrows a voice from the crowd
  speaker(x, z) {
    const someone = this.peds && this.peds.peds && this.peds.peds.find((p) => p.voice && !p.cop);
    return { h: { group: { position: new THREE.Vector3(x, this.world.heightAt(x, z), z) } }, voice: someone ? someone.voice : { pitch: 0.9, age: 40 } };
  }
  pickKind() {
    const ks = Object.keys(ENC).filter((k) => !this.used.has(k));
    if (!ks.length) { this.used.clear(); return this.pickKind(); }
    let t = 0; for (const k of ks) t += ENC[k].w;
    let r = Math.random() * t; for (const k of ks) { r -= ENC[k].w; if (r <= 0) return k; }
    return ks[0];
  }
  // a pavement point 20 to 40 m from the player
  spot() {
    const P = this.player.pos, lanes = this.world.lanes || [];
    for (let tries = 0; tries < 40; tries++) {
      const l = lanes[(Math.random() * lanes.length) | 0]; if (!l || !l.pts || l.L < 6) continue;
      const q = l.pts[(Math.random() * l.pts.length) | 0], d = Math.hypot(q.x - P.x, q.z - P.z);
      if (d > 20 && d < 40) return { x: q.x, z: q.z };
    }
    return null;
  }
  start() {
    const kind = this.pickKind(), E = ENC[kind], at = this.spot(); if (!at) return false;
    const P = this.player.pos;
    const cur = { kind, E, t: 0, lineT: 1.5, i: 0, farI: 0, x: at.x, z: at.z, pd: null, mesh: null, heard: false };
    if (E.voice) {
      cur.pd = this.speaker(at.x, at.z);
      cur.mesh = grate(); cur.mesh.position.set(at.x, this.world.heightAt(at.x, at.z) + 0.012, at.z); cur.mesh.rotation.y = Math.random() * Math.PI; this.scene.add(cur.mesh);
    } else {
      const pd = this.peds && this.peds.nearest ? this.peds.nearest(at.x, at.z, 26) : null;
      if (!pd) return false;
      const g = pd.h.group.position; if (Math.hypot(g.x - P.x, g.z - P.z) < 12) return false;
      cur.pd = pd; cur.x = g.x; cur.z = g.z; pd.encounter = kind;
      // something to look at for the iguana feud: a point a few steps off
      const a = Math.random() * Math.PI * 2; cur.lx = g.x + Math.sin(a) * 3; cur.lz = g.z + Math.cos(a) * 3;
      this.hold(cur, 1);
      if (E.prop) { cur.mesh = E.prop === "cooler" ? cooler() : jar(); const f = pd.h.group.rotation.y; cur.mesh.position.set(g.x + Math.sin(f) * 0.6, this.world.heightAt(g.x, g.z), g.z + Math.cos(f) * 0.6); cur.mesh.rotation.y = f; this.scene.add(cur.mesh); }
    }
    this.used.add(kind); this.cur = cur; return true;
  }
  // keep the performer standing, turned to whoever they're talking to
  hold(cur, secs) {
    const pd = cur.pd, P = this.player.pos;
    const tx = cur.E.look ? cur.lx : P.x, tz = cur.E.look ? cur.lz : P.z;
    if (this.peds.stare) this.peds.stare(pd, tx, tz, secs); else pd.pause = Math.max(pd.pause || 0, secs);
  }
  end(farewell) {
    const cur = this.cur; if (!cur) return;
    if (farewell && cur.E.end && cur.heard) this.say(cur.E.end, cur.pd, "calm");
    if (cur.mesh) { this.scene.remove(cur.mesh); cur.mesh.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); }
    if (cur.pd && !cur.E.voice) { cur.pd.encounter = null; cur.pd.stare = null; cur.pd.pause = 0; }
    this.cur = null; this.wait = GAP[0] + Math.random() * (GAP[1] - GAP[0]);
  }
  // calm: on foot, outdoors, not wanted, nothing else going on
  update(dt, calm) {
    const cur = this.cur;
    if (!cur) { if (calm && (this.wait -= dt) <= 0) { if (!this.start()) this.wait = 6; } return; }
    cur.t += dt;
    const pd = cur.pd, P = this.player.pos;
    if (!cur.E.voice && (pd.dead || pd.incap || pd.ko || pd.down > 0 || pd.fear || pd.free || pd.inCar)) { this.end(false); return; }
    const g = pd.h.group.position, d = Math.hypot(g.x - P.x, g.z - P.z);
    if (d > 70 || cur.t > 150) { this.end(false); return; }
    if (!cur.E.voice) this.hold(cur, d < 30 ? 1.2 : 0.6);
    if (!calm) return;
    cur.lineT -= dt;
    if (cur.lineT > 0) return;
    if (cur.E.voice && cur.E.far && d > 9 && d < 26) {
      this.say(cur.E.far[cur.farI++ % cur.E.far.length], pd, "scared"); cur.heard = true; cur.lineT = 5 + Math.random() * 3;
    } else if (d <= (cur.E.voice ? 9 : 16)) {
      if (cur.i >= cur.E.near.length) { this.end(true); return; }
      this.say(cur.E.near[cur.i++], pd, cur.kind === "drain" ? "scared" : "calm"); cur.heard = true; cur.lineT = 4.5 + Math.random() * 3;
      if (!cur.E.voice && this.peds.react && Math.random() < 0.5) this.peds.react(pd, pick(["agree", "headShake"]), 1.2);
    } else cur.lineT = 1;
  }
}

/* ---------------- props ---------------- */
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
