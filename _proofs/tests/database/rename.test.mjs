import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { app } from "../app.mjs";

test("Lock.rename_before_stale: nothing runs between the check and the rename", async () => {
  const a = await app();
  await a.controller.ProgressionController.increaseProgression("pushesCount");
  const { readFileSync, renameSync } = fs;
  let turned = false;
  let observed;
  // The lock check reads the marker: queue a callback from there
  fs.readFileSync = (file, ...rest) => {
    if (String(file).endsWith(".lock")) {
      turned = false;
      queueMicrotask(() => (turned = true));
    }
    return readFileSync(file, ...rest);
  };
  fs.renameSync = (from, to) => {
    if (String(from).endsWith(".tmp")) {
      observed = turned;
    }
    return renameSync(from, to);
  };
  try {
    await a.model.db_model.saveDB();
  } finally {
    Object.assign(fs, { readFileSync, renameSync });
  }
  assert.equal(observed, false);
  await a.close();
});
