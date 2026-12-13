import { test } from "node:test";
import assert from "node:assert/strict";
import { app } from "../app.mjs";

test("Completeness.startup_unlocks_every_met: a passed threshold is unlocked", async () => {
  const a = await app();
  const name = "extensionsInstalledCount";
  const unlocked = async () =>
    (await a.achievement.default.getAchievementChainsRawFormat({ criterias: [name] }))
      .chains[0].achievedCount;
  // As left by a version that did not have the tiers yet: counted, not checked
  await a.progression.default.updateValue({ name }, "100");
  assert.equal(await unlocked(), 0);
  await a.controller.ProgressionController.unlockCompletedAchievements();
  assert.ok((await unlocked()) > 0);
  await a.close();
});
