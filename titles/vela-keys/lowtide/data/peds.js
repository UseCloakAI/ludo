/* Special kinds of people in the crowd, as data. The browser and the online server both load this file. Everyone is
   built from a seed, and a seed that falls in a kind's share gets that kind's looks, so every screen builds the same
   person. Most of the crowd is nobody in particular (randomPerson in game/human.js).

   { id, share: 0.02 (two in a hundred), look: { any of randomPerson's fields }, brave: 0..1 (optional) } */
export const PED_TYPES = [];

const roll = (seed) => ((Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) / 4294967296);
export function typeOf(seed) { let r = roll(seed); for (const t of PED_TYPES) { r -= t.share; if (r < 0) return t; } return null; }
