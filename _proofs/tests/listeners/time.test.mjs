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
