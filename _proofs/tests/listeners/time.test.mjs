import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { app } from "../app.mjs";

const listeners = () => app({ time: "src/listeners/time" });
const at = (seconds) => Date.UTC(2026, 0, 5, 12) + seconds * 1000;

async function focus(a, events) {
  mock.timers.enable({ apis: ["Date"], now: at(0) });
  for (const [seconds, focused] of events) {
    mock.timers.setTime(at(seconds));
    await a.time.timeListeners.handleWindowStateChange({ focused });
  }
  const [session] = await a.session.DailySession.getSessions("2026-01-05", "2026-01-05");
  mock.timers.reset();
  return session.duration;
}

test("Focus.interval_counted: a repeated focus keeps the interval", async () => {
  const a = await listeners();
  assert.equal(await focus(a, [[0, true], [50, true], [60, false]]), 60);
  await a.close();
});

test("OncePerDay.once_per_local_date: one night owl session per night", async () => {
  const timezone = process.env.TZ;
  process.env.TZ = "Etc/GMT-2"; // UTC+2
  try {
    const a = await listeners();
    await a.time.timeListeners.trackTimeOfDaySession(new Date(2026, 0, 5, 0, 0));
    await a.time.timeListeners.trackTimeOfDaySession(new Date(2026, 0, 5, 3, 0));
    assert.equal(await a.value("nightOwlSessionsCount"), 1);
    await a.close();
  } finally {
    if (timezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = timezone;
    }
  }
});

test("Time.duration_nonneg: a clock stepping back subtracts nothing", async () => {
  const a = await listeners();
  assert.equal(await focus(a, [[60, true], [0, false]]), 0);
  await a.close();
});
