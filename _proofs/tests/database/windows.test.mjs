import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { app } from "../app.mjs";

const day = (n) => new Date(Date.UTC(2026, 0, n, 12));
const date = (n) => day(n).toISOString().split("T")[0];

test("Time.two_weeks_is_14_days: today and the 13 days before", async () => {
  const a = await app();
  mock.timers.enable({ apis: ["Date"], now: day(30) });
  for (let n = 1; n <= 30; n++) {
    await a.session.DailySession.getOrCreate(date(n), 1);
  }
  await a.timespent.TimeSpentController.updateTimeSpentFromSessions();
  assert.equal(await a.value("twoWeeksTimeSpentCount"), 14);
  mock.timers.reset();
  await a.close();
});
