import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "../../harness.mjs";

test("Sqlite.byte_order_is_code_point_order: emoji sort last", async () => {
  const { sqlite } = await load({ sqlite: "src/utils/sqlite" });
  const titles = ["\u{1F600}", "\uFF21", "a"];
  assert.deepEqual(titles.sort(sqlite.compareValues), ["a", "\uFF21", "\u{1F600}"]);
});
