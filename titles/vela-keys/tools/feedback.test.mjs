import { test } from "node:test";
import assert from "node:assert/strict";
import { Police } from "../lowtide/game/police.js";

test("Crime Reported plays once per wanted period, even when starting above one star", () => {
  const cues = [];
  const police = {
    level: 0, hud: {}, cops: [],
    sfx: { wantedUp: (level, first) => cues.push([level, first]) },
    mobilizePatrols() {}, standDown() {}, clearPerimeter() {}, syncHud() {}
  };
  for (const level of [2, 2, 3, 1, 0, 1]) {
    Police.prototype.setLevel.call(police, level, { seen: false });
  }
  assert.deepEqual(cues, [[2, true], [3, false], [1, true]]);
});
