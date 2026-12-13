import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { load, tempDir } from "../../harness.mjs";

const lockModule = () => load({ lock: "src/database/lock" }).then((m) => m.lock.db_lock);

test("Lock.every_path_lockable: long database paths can be locked", async () => {
  const db_lock = await lockModule();
  const dir = tempDir();
  for (const length of [153, 154, 4000]) {
    const database = path.join(dir, "d".repeat(length - dir.length - 1));
    assert.equal(await db_lock.acquireLock(database), true, `${length} bytes`);
    assert.equal(db_lock.holdsLock(), true);
    await db_lock.releaseLock();
    // A marker left by a dead instance can be taken over
    fs.writeFileSync(db_lock.getLockFilePath(database), '{"pID":1,"lockTime":0}');
    assert.equal(await db_lock.acquireLock(database), true, `takeover ${length} bytes`);
    await db_lock.releaseLock();
  }
});
