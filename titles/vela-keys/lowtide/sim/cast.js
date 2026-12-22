/* The people seen in cars nobody is being animated in, online: one set of characters, the same on every screen. A car
   says which of them is at the wheel (components.js, face); each screen builds them from these numbers (peds.js, newLook).
   The server's nearby drivers are the same people, so a face doesn't change as you get closer. Drivers come first. */
export const CAST = [
  ...[1123, 20477, 3391, 48112, 5077, 61553, 7019, 83401].map((seed) => ({ kind: "driver", seed })),
  { kind: "police", seed: 9091 }, { kind: "police", seed: 10337 }, { kind: "swat", seed: 11173 }
];
export const DRIVERS = CAST.filter((p) => p.kind === "driver").length;
