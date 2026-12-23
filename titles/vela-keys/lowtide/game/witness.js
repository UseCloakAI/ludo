/* What a witness says. Nothing here is a fixed line: each reaction and each 911 call is put together from the
   event itself (what was used, what happened, to whom, by whom) and from the person (how shaken they are),
   so two people who saw the same thing never say it the same way. police.js decides who reacts and who calls,
   and when; peds.js plays it (the shock, the fumble for the phone, the call). "[a|b|c]" here is a random pick,
   made now; "{rough|clean}" is left for lang.js (the Strong language setting) to settle when it's spoken.

   info: { kind, weapon: pistol|shotgun|gun|melee|bat|machete|fists|car|blast, dead, decap, fight,
           victim: man|woman|cop, perp: man|woman,
           bits: what they could make out of whoever did it (evidence.js), wearing, hair, carDesc, fleeDir } */

import { FACE, CLOTHES, CAR } from "./evidence.js?v=dev";

const R = Math.random;
const pick = (L) => L[(R() * L.length) | 0];
// "[a|b]" -> one of them (nested brackets are fine; "{x|y}" is protected so its "|" never splits "[...]")
function roll(s) {
  const saved = [];
  s = s.replace(/\{[^{}]*\}/g, (m) => `\x00${saved.push(m) - 1}\x00`);
  for (let i = 0; i < 6 && s.includes("["); i++) {
    s = s.replace(/\[([^\[\]]*)\]/g, (_, body) => pick(body.split("|")));
  }
  return s.replace(/\x00(\d+)\x00/g, (_, idx) => saved[+idx]);
}
const cap = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
const tidy = (s) => s.replace(/\s+/g, " ").replace(/\s+([,.!?])/g, "$1").replace(/([!?])\1{2,}/g, "$1$1").replace(/\.{4,}/g, "...").trim();

// How clearly the witness could identify the suspect & getaway car (0..1)
export function credibility(info) {
  if (!info) return 0.5;
  if (info.sawSuspect === false) return 0;
  const dist = info.dist ?? 18;
  const night = info.night ?? 0;
  let c = 1 - Math.max(0, Math.min(1, (dist - 8) / 42)) * 0.55;
  c *= 1 - Math.max(0, Math.min(1, night)) * 0.35;
  if (info.masked) c *= 0.45;
  return Math.max(0.1, Math.min(1, c));
}

/* ---- the people in it ---- */
function perp(info) {
  if (info.masked) return roll("[someone in a mask|a masked person|somebody wearing a mask|someone with a mask on]");
  if (credibility(info) < 0.36) return roll("[somebody|someone|somebody in dark clothes|a figure]");
  const w = info.perp === "woman";
  return roll(w ? "[a woman|some woman|this woman|some lady|this lady|a girl|some chick]" : "[a man|some guy|this guy|a guy|some dude|this man]");
}
function victim(info) {
  if (info.victim === "cop") return roll("[a cop|a police officer|an officer|one of your guys]");
  if (info.victim === "woman") return roll("[a woman|some woman|this lady|a girl|this poor woman|a lady]");
  return roll("[a man|some guy|this guy|a guy|this poor guy|some man]");
}
const victimFem = (info) => info.victim === "woman" || (info.victim === "cop" && info.victimSex === "woman");
const victimKnown = (info) => info.victim === "woman" || info.victim === "man" || (info.victim === "cop" && !!info.victimSex);
const pro = (info) => (victimFem(info) ? "she" : victimKnown(info) ? "he" : "they");
const proObj = (info) => (victimFem(info) ? "her" : victimKnown(info) ? "him" : "them");
const isGun = (w) => w === "pistol" || w === "shotgun" || w === "gun" || w === "carbine" || w === "rifle";
function weaponName(w, kind) {
  if (w === "shotgun") return roll("[a shotgun|{a fucking shotgun|a shotgun}|a big gun|a shotgun or something]");
  if (w === "carbine" || w === "rifle") return roll("[a rifle|a big rifle|some kind of assault rifle|a tactical gun]");
  if (w === "pistol" || w === "gun") return roll("[a gun|a pistol|a handgun|a gun, a real gun]");
  if (w === "machete") return roll("[a machete|a big knife|a machete or something|like a, a machete]");
  if (w === "bat" || w === "melee") return roll("[a bat|a baseball bat|a bat or a pipe or something]");
  return kind === "shots" ? roll("[a gun|some kind of gun]") : "a weapon";
}

/* ---- the first second: a gasp, a swear, a "no no no" ---- */
// how bad it is, 0..1, from what they saw
export function severity(info) {
  if (!info) return 0.4;
  if (info.decap) return 1;
  if (info.dead) return info.victim === "cop" ? 0.95 : 0.85;
  if (info.kind === "explosion") return 0.8;
  if (info.weapon === "car") return 0.7;
  if (isGun(info.weapon)) return info.kind === "shots" ? 0.55 : 0.7;
  if (info.weapon === "machete") return 0.7;
  return 0.35;
}
export function shock(info, shaky = 0.5) {
  info = info || {};
  const sev = severity(info), r = R();
  if (sev < 0.45 && r < 0.4) return roll("[Hey! Hey!|Whoa, whoa!|Oh, come on!|Jesus!|Yo, what the hell?|Oh my God.|Damn!]");
  const sw = [
    "{Holy fuck!|Holy- oh my God!}", "{Holy shit!|Oh my God!}", "{Shit, shit, shit!|No, no, no!}", "{What the fuck?!|What the hell?!}", "{Fuck!|Oh God!}",
    "Oh my God! Oh my God!", "No no no no!", "{Jesus fucking Christ!|Jesus Christ!}", "{Oh shit!|Oh no!}", "What- what was that?!", "{Holy fucking shit!|Holy- holy cow!}", "Oh God, oh God!"
  ];
  let a = pick(sw);
  // a second beat, depending on what it was
  const tail = info.decap ? "[ $His head!| $His- $his head!| Oh God, the head!| That's- that's not real!|]"
    : info.dead && info.weapon === "car" ? "[ They ran right over $him!| Did that just happen?!| They didn't even stop!|]"
    : info.dead ? "[ Is- is $he dead?!| $He's not moving!| Oh God, is $he okay?!| They just killed $him!|]"
    : info.kind === "shots" || isGun(info.weapon) ? "[ Get down!| Gun! Gun!| Is that a real gun?!| Run!|]"
    : info.kind === "explosion" ? "[ My ears!| Get away from it!| Everybody run!|]"
    : "[ Somebody stop them!| Hey, leave $him alone!| Stop!|]";
  if (R() < 0.55 + shaky * 0.3) {
    const f = victimFem(info), known = victimKnown(info);
    a += roll(tail).replace(/\$His/g, known ? (f ? "Her" : "His") : "Their").replace(/\$his/g, known ? (f ? "her" : "his") : "their")
      .replace(/\$He's/g, known ? (f ? "She's" : "He's") : "They're").replace(/\$he/g, known ? (f ? "she" : "he") : "they").replace(/\$him/g, known ? (f ? "her" : "him") : "them");
  }
  return tidy(a);
}

/* ---- the fumble: someone with the phone out, thumbing it ---- */
export function dialing() {
  return roll(pick(["Come on, come on...", "{Shit, shit, which- okay.|Okay, okay, which one...}", "Nine... one... one...", "Answer, answer, answer...", "Where's- my phone, my phone...", "Oh God, okay, okay.", "Pick up, pick up...", "My hands are shaking..."]));
}

/* ---- the call itself: a stammering start, what happened, where, and please hurry ---- */
function report(info) {
  info = info || {};
  const P = perp(info), V = victim(info), W = weaponName(info.weapon, info.kind), he = pro(info), him = proObj(info);
  const perpHis = info.masked || credibility(info) < 0.36 ? "their" : info.perp === "woman" ? "her" : "his";
  const F = (s) => s.replace(/\$P/g, P).replace(/\$V/g, V).replace(/\$W/g, W).replace(/\$he/g, he).replace(/\$him/g, him);
  let L;
  if (info.kind === "explosion") L = ["a car just blew up", "there's been an explosion, a car just exploded", "somebody blew up a car, there's fire everywhere", "a car, a car just went up, like, boom"];
  else if (info.kind === "carjack") L = ["$P just pulled somebody out of their car and drove off", "somebody's stealing a car, $P just yanked the driver out", "$P just carjacked someone, right in front of me"];
  else if (info.kind === "copcar") L = ["$P just stole a police car", "somebody's driving off in one of your cop cars"];
  else if (info.decap) L = isGun(info.weapon)
    ? ["$P just shot $V in the head, and the head's- it's gone", "$P with $W just blew $V's head off", "$P shot $V and, oh God, there's no head, there's no head"]
    : ["$P just cut $V's head off", "$P has $W and just- just took $V's head off", "there's $V with no head, $P did it with $W"];
  else if (info.weapon === "car") L = info.dead
    ? ["$P just ran over $V, on purpose", "somebody just ran $V down and $he's not moving", "$P just drove right into $V, I think $he's dead", "a car just ran over $V and kept going"]
    : ["$P just hit $V with a car", "somebody just ran into $V with a car, $he's hurt bad", "$P just ran $V down"];
  else if (info.fight && info.dead) L = ["a fight just got out of hand and $V is dead", "there was a fight and now $V's not moving", "these two were fighting and $P just killed $him", "a fight, it was just a fight, and now $V is dead"];
  else if (info.kind === "shots") L = ["$P has $W and is shooting", "$P is shooting at people", "somebody's firing a gun, it's $P with $W", "$P just started shooting, there's $W"];
  else if (isGun(info.weapon)) L = info.dead
    ? ["$P just shot $V", "$P has $W and just killed $V", "$V just got shot, $he's not moving", "$P just shot $V dead, right here"]
    : ["$P just shot $V", "$P with $W just shot $V, $he's bleeding", "$V's been shot, $P has $W"];
  else if (info.weapon === "machete") L = info.dead
    ? ["$P has $W and just killed $V", "$P is hacking at $V with $W, $he's dead, I think $he's dead", "$P just cut up $V with $W"]
    : ["$P has $W and is attacking $V", "$P is swinging $W at people", "$P just cut $V with $W"];
  else if (info.weapon === "bat" || info.weapon === "melee") L = info.dead
    ? ["$P just beat $V to death with $W", "$P hit $V with $W and $he's not moving"]
    : ["$P is beating $V with $W", "$P has $W and is hitting people"];
  else L = info.dead
    ? ["$P just beat $V to death", "$P was beating on $V and now $he's not moving", "$V's dead, $P just killed $him with $his bare hands"]
    : ["$P is beating the {shit|hell} out of $V", "$P is attacking $V", "somebody's getting jumped, $P is beating on $V"];
  return F(pick(L)).replace(/\$his/g, perpHis);
}
export function call(info, street, shaky = 0.5) {
  info = info || {};
  const lines = [];
  const cred = credibility(info);
  const proCap = info.masked || cred < 0.36 ? "They're" : info.perp === "woman" ? "She's" : "He's";
  // the start: a stammer, more of it the more shaken they are
  const open = pick(["Hello? Hello?", "Yeah, hi, I-", "Police? I-", "Hi, um-", "911? Okay. Okay.", "Hello, yes, I-", "Oh thank God, I-", "Yeah, I need-"]);
  const stam = pick(["I uhhh...", "I, uh, I-", "um, there's- there's-", "I just- I just saw-", "okay, okay, uh...", "I don't- I don't know what-", "uh, I need, I need-"]);
  lines.push(tidy(R() < 0.3 + shaky * 0.5 ? open + " " + stam : R() < 0.5 ? open : cap(stam)));
  // what happened, sometimes with "I need police" in front, sometimes after
  const need = pick(["I need police here right now!", "I need police, right now, please!", "You need to send someone, now!", "Send the police, please!", "I need an ambulance and police!", "Help, please, I need help here!", "Please send somebody!"]);
  const what = cap(report(info)) + pick(["!", "!", "!!", ".", ", oh my God!"]);
  lines.push(tidy(R() < 0.55 ? need + " " + what : what + " " + need));
  // where (skip awkward repetition if street is generic fallback)
  const namedStreet = street && street !== "the street";
  if (namedStreet && R() < 0.78) {
    lines.push(tidy(roll(pick([
      "I'm on " + street + ".",
      "It's on " + street + ", [I think|by the|near the corner]...",
      street + "! It's " + street + "!",
      "Where? Uh, " + street + ", I'm on " + street + ".",
      "I don't- " + street + ", I think it's " + street + "."
    ]))));
  } else if (street && R() < 0.45) {
    lines.push(tidy(roll("Right out here on the street, [by the corner|out in the open]!")));
  }
  // what they can say about who did it, which is what goes on file: the clothes, the hair, the car and where it went
  const b = info.bits ?? (cred >= 0.52 ? CAR : 0), worn = b & CLOTHES && info.wearing, hair = b & FACE && info.hair;
  if (worn || hair) {
    const got = proCap.replace(/'(re|s)$/, (m) => (m === "'re" ? "'ve" : m)) + " got ";
    lines.push(tidy(roll(worn ? "[$PRO wearing|$PRO in|Look for] " + info.wearing + (hair ? ", [and|with] " + info.hair : "") + "[.|!]" : got + info.hair + "[.|!]").replace("$PRO", proCap)));
  }
  if (b & CAR && info.carDesc) {
    const dirBit = info.fleeDir ? ", heading " + info.fleeDir : "";
    lines.push(tidy(roll(pick([
      "$PRO in " + info.carDesc + dirBit + "!",
      "They got into " + info.carDesc + dirBit + ".",
      "Look for " + info.carDesc + dirBit + "!"
    ])).replace("$PRO", proCap)));
  } else if (info.masked && R() < 0.65) {
    lines.push(tidy(roll("I couldn't see their face, they've got a mask on!")));
  } else if (info.bits === 0 && R() < 0.8) {
    lines.push(tidy(roll("[I didn't see who did it!|I didn't get a look at them!|I don't know who it was, it happened so fast!|I just heard it, I didn't see anybody!]")));
  }
  // and the end
  if (R() < 0.7) {
    lines.push(roll(pick([
      "Please hurry!", "Please, just hurry!", "{Hurry the fuck up!|Hurry up, please!}",
      "$PRO still here, please!", "Oh God, please hurry...", "I'm- I'm hiding, please come.", "No, I don't know who they are! Just come!"
    ])).replace("$PRO", proCap));
  }
  return lines;
}
