import { test } from "node:test";
import assert from "node:assert/strict";
import { app } from "../app.mjs";

test("Pagination.tierPage_bounded: a limit of 0 returns nothing", async () => {
  const a = await app();
  const { achievements } = await a.achievement.default.getAchievementsRawFormat({ limit: 0 });
  assert.equal(achievements.length, 0);
  await a.close();
});
