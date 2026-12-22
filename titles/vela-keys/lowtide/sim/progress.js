/* What the server keeps for a player between visits: money and online stats. Only a server ever writes it (worlds send it
   to whoever hosts them; Cloak Brain stores it on the Ludo account). A client can't set any of it.

   Changing the shape: raise SHAPE by one and add a step that turns the previous version into the new one. Never edit an
   old step: somebody's save is still on it. */
export const SHAPE = 1;
export const START_CASH = 4820;   // what everyone in Vela Keys starts with, alone or online

// STEPS[n] turns a save of version n into version n + 1
export const STEPS = {
  0: () => ({})   // nothing before version 1 was ever kept
};
const whole = (v, d, lo = 0, hi = 1e9) => (Number.isFinite(+v) && v !== null ? Math.max(lo, Math.min(hi, Math.round(+v))) : d);

// a save as it's used: brought up to date, anything missing or out of range put right. Never throws: a bad save starts fresh
export function open(raw) {
  let s = raw && typeof raw === "object" ? raw : { v: 0 }, v = whole(s.v, 0);
  if (v > SHAPE) return null;   // written by a newer build (someone went back from beta): leave it alone, and don't write over it
  try { while (v < SHAPE) { s = STEPS[v]({ ...s }); v++; } } catch (e) { s = {}; }
  const t = s.stats || {};
  return { v: SHAPE, cash: whole(s.cash, START_CASH), stats: { kills: whole(t.kills, 0), deaths: whole(t.deaths, 0), arrests: whole(t.arrests, 0) } };
}
