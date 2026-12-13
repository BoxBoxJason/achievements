import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { app } from "../app.mjs";

const day = (n) => new Date(Date.UTC(2026, 0, n, 12));
const date = (n) => day(n).toISOString().split("T")[0];

test("Streak.count_is_run: a day without a call does not hide a gap", async () => {
  const a = await app();
  mock.timers.enable({ apis: ["Date"], now: day(1) });
  for (const n of [1, 2, 3, 4, 5, 7, 8]) {
    mock.timers.setTime(day(n).getTime());
    await a.session.DailySession.getOrCreate(date(n), 60);
    if (n !== 7) {
      await a.timespent.TimeSpentController.updateConnectionStreak();
    }
  }
  assert.equal(await a.value("currentConnectionStreak"), 2);
  assert.equal(await a.value("maxConnectionStreak"), 5);
  mock.timers.reset();
  await a.close();
});
