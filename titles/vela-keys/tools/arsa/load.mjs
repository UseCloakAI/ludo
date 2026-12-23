import { readFile } from "node:fs/promises";
import { loadArsa, arsaStats } from "../../lowtide/game/arsa.js?v=dev";
await loadArsa(await readFile(new URL("../../lowtide/vendor/arsa/vela_arsa.wasm", import.meta.url)));
process.on("exit", () => {
  console.log("ARSA", arsaStats);
  if (!arsaStats.ticks || arsaStats.failures) process.exitCode = 1;
});
