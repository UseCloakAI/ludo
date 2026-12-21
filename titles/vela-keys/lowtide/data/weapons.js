/* Every weapon in Vela Keys, as data. The browser and the online server both load this file, so a number changed here
   changes the same way alone and online.
     hold: how it's held (pistol, long, bat) · mag, reserve · damage per round (or blow) · rate, reload: seconds
     spread: radians · range: metres · pellets per shot · model: whose looks it borrows until it has its own · pump */
export const WEAPONS = {
  pistol: { id: "pistol", name: "Pistol", hold: "pistol", mag: 12, reserve: 60, damage: 34, rate: 0.16, reload: 1.4, spread: 0.004, range: 180, pellets: 1, recoil: 0.03 },
  melee: { id: "melee", name: "Bat", hold: "bat", melee: true, damage: 48, rate: 0.62 },
  machete: { id: "machete", name: "Machete", hold: "bat", melee: true, blade: true, damage: 55, rate: 0.55 },
  shotgun: { id: "shotgun", name: "Pump Shotgun", hold: "long", mag: 6, reserve: 24, damage: 16, rate: 0.95, reload: 0.55, perShell: true, spread: 0.055, range: 70, pellets: 8, recoil: 0.085, pump: true }
};
// what everybody carries, in slot order (0 is bare hands). New ones go on the end.
export const CARRIED = ["pistol", "shotgun", "melee", "machete"];
// the wheel: eight places like the real thing; empty ones wait for later weapons
export const WHEEL = [null, "melee", "pistol", "smg", "shotgun", "rifle", "sniper", "machete"];
// how much a hit counts, by where it lands
export const ZONE_DMG = { head: 10, neck: 1.65, chest: 1.0, pelvis: 0.9, armL: 0.45, armR: 0.45, legL: 0.5, legR: 0.5 };
