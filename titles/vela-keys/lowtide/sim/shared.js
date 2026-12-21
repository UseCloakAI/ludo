/* The one switchboard for things that happen in Vela Keys. Alone, everything marked here just runs. On a server a CUE
   (something people see: a dent, a gunshot, a body going down) is also sent to whoever's near, and a client runs the
   same function; a RULE (who's hurt, what it costs, who panics) only ever runs on the server. See docs/online-sync.md. */
import { Cues } from "../lge/live/cues.js?v=dev";
export const cues = new Cues();
export const online = () => cues.mode === "client";    // showing a world a server runs
export const serving = () => cues.mode === "server";
export const deciding = () => cues.mode !== "client";  // this copy of the game decides what happens
