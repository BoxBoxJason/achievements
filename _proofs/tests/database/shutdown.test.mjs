import { test } from "node:test";
import assert from "node:assert/strict";
import { app, settle } from "../app.mjs";

test("Persistence.every_count_persisted: a count during the final save is kept", async () => {
  const first = await app();
  const closing = first.close();
  await settle();
  await first.controller.ProgressionController.increaseProgression("pushesCount");
  await closing;
  const second = await app({}, undefined, first.context);
  assert.equal(await second.value("pushesCount"), 1);
  await second.close();
});
