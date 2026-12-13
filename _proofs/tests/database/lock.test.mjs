import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { load, tempDir } from "../../harness.mjs";

const lockModule = () => load({ lock: "src/database/lock" }).then((m) => m.lock.db_lock);

test("Lock.every_path_lockable: long database paths can be locked", async () => {
  const db_lock = await lockModule();
  const dir = tempDir();
  for (const length of [153, 154, 1000]) {
    // Nested directories: a single name cannot be that long
    let database = dir;
    while (length - database.length > 101) {
      database = path.join(database, "d".repeat(50));
    }
    database = path.join(database, "d".repeat(length - database.length - 1));
    assert.equal(database.length, length);
    assert.equal(await db_lock.acquireLock(database), true, `${length} bytes`);
    assert.equal(db_lock.holdsLock(), true);
    await db_lock.releaseLock();
    // A marker left by a dead instance can be taken over
    fs.writeFileSync(db_lock.getLockFilePath(database), '{"pID":1,"lockTime":0}');
    assert.equal(await db_lock.acquireLock(database), true, `takeover ${length} bytes`);
    await db_lock.releaseLock();
  }
});

test("Lock.same_database_contend: one writer across temp directories", async () => {
  const [first, second] = [await lockModule(), await lockModule()];
  const database = path.join(tempDir(), "achievements.sqlite");
  const tmpdir = process.env.TMPDIR;
  const [a, b] = [tempDir(), tempDir()];
  try {
    process.env.TMPDIR = a;
    assert.equal(await first.acquireLock(database), true);
    // Another process: same pid namespace, so disguise ours as its parent
    const marker = `${database}.lock`;
    const owner = JSON.parse(fs.readFileSync(marker, "utf8"));
    fs.writeFileSync(marker, JSON.stringify({ ...owner, pID: process.ppid }));
    process.env.TMPDIR = b;
    assert.equal(await second.acquireLock(database), false);
  } finally {
    await first.releaseLock();
    await second.releaseLock();
    if (tmpdir === undefined) {
      delete process.env.TMPDIR;
    } else {
      process.env.TMPDIR = tmpdir;
    }
  }
});
