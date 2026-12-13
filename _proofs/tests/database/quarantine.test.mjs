import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { context } from "../../harness.mjs";
import { app } from "../app.mjs";

test("Persistence.damaged_file_always_kept: activation fails if it cannot be moved", async () => {
  const storage = context();
  const file = path.join(storage.globalStorageUri.fsPath, "achievements.sqlite");
  fs.writeFileSync(file, "damaged but precious");
  const rename = fs.promises.rename;
  fs.promises.rename = async (from, to) => {
    if (to.includes(".corrupted-")) {
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    }
    return rename(from, to);
  };
  try {
    await assert.rejects(app({}, undefined, storage), /could not be moved aside/);
  } finally {
    fs.promises.rename = rename;
  }
  assert.equal(fs.readFileSync(file, "utf8"), "damaged but precious");
  assert.equal(fs.existsSync(`${file}.lock`), false, "The lock is released");
});
