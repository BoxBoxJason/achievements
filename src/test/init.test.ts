import * as assert from "node:assert";
import * as vscode from "vscode";
import * as path from "node:path";
import { db_model } from "../database/model/model";
import { db_lock } from "../database/lock";
import { db_init } from "../database/model/init/init";
import Achievement from "../database/model/tables/Achievement";
import Progression from "../database/model/tables/Progression";
import { catalog } from "../database/model/catalog";
import { constants } from "../constants";
import { getMockContext, cleanupMockContext } from "./utils";

const findByTitle = (title: string) =>
  catalog.all().find((entry) => entry.title === title);

suite("Database Init Test Suite", () => {
  let context: vscode.ExtensionContext;

  setup(async () => {
    context = getMockContext();
    db_lock._resetState();
    db_model._resetState();
    await db_model.activate(
      context,
      path.join(context.globalStorageUri.fsPath, "test.sqlite"),
    );
  });

  teardown(async () => {
    await db_model.deactivate();
    cleanupMockContext(context);
  });

  async function count(query: string, params: string[] = []): Promise<number> {
    const db = await db_model.getDB();
    return Number(db.exec(query, params)[0].values[0][0]);
  }

  /**
   * Store a 4 tier chain the way an older version of the extension seeds
   * its catalog: achievements, criteria, labels and requirement rows
   *
   * @param {string} progressionName - The progression of the criteria
   * @param {string} prefix - Title of the tiers, before the tier number
   * @param {number[]} achievedTiers - Tiers (1-4) stored as unlocked
   */
  async function storeOlderVersionChain(
    progressionName: string,
    prefix: string,
    achievedTiers: number[] = [],
  ) {
    await Progression.toDB([
      new Progression({ name: progressionName, type: "integer", value: 3 }),
    ]);
    const db = await db_model.getDB();
    for (let tier = 1; tier <= 4; tier++) {
      const achieved = achievedTiers.includes(tier);
      db.run(
        `INSERT INTO achievements
          (title, icon, category, "group", description, tier, exp, hidden, repeatable, achieved, achievedAt)
         VALUES (?, 'LEGACY', 'productivity', 'Legacy', 'old', ?, 10, 0, 0, ?, ?)
         ON CONFLICT(title) DO UPDATE SET description = excluded.description`,
        [`${prefix} ${tier}`, tier, achieved ? 1 : 0, achieved ? "2025-01-01T00:00:00.000Z" : null],
      );
      db.run(
        `INSERT INTO achievement_criterias (achievement_id, progression_id, required_value, "type")
         SELECT a.id, p.id, ?, 'number' FROM achievements a, progressions p
         WHERE a.title = ? AND p.name = ?`,
        [String(tier * 10), `${prefix} ${tier}`, progressionName],
      );
      db.run(
        `INSERT INTO achievement_labels (achievement_id, label)
         SELECT id, 'legacy' FROM achievements WHERE title = ?`,
        [`${prefix} ${tier}`],
      );
      if (tier > 1) {
        db.run(
          `INSERT INTO achievement_requirements (achievement_id, requirement_id)
           SELECT a.id, r.id FROM achievements a, achievements r
           WHERE a.title = ? AND r.title = ?`,
          [`${prefix} ${tier}`, `${prefix} ${tier - 1}`],
        );
      }
    }
  }

  /** Restart the database module on the same file */
  async function restart() {
    await db_model.deactivate();
    db_lock._resetState();
    db_model._resetState();
    await db_model.activate(
      context,
      path.join(context.globalStorageUri.fsPath, "test.sqlite"),
    );
  }

  test("the database should not store the achievement catalog", async () => {
    for (const table of [
      "achievements",
      "achievement_criterias",
      "achievement_labels",
      "achievement_requirements",
    ]) {
      assert.strictEqual(await count(`SELECT COUNT(*) FROM ${table}`), 0, table);
    }
    assert.ok(catalog.all().length > 2000, "The catalog is built in memory");
    assert.strictEqual(await db_init.compactCatalog(), false);
    assert.strictEqual(await db_init.syncDefaultProgressions(), 0);
  });

  test("activate should remove the achievements of obsolete progressions, even unlocked ones", async () => {
    const [obsolete] = db_init.OBSOLETE_PROGRESSIONS;
    await storeOlderVersionChain(obsolete, "Legacy", [1]);

    await db_init.activate();

    assert.strictEqual(
      await count("SELECT COUNT(*) FROM achievements WHERE title LIKE 'Legacy %'"),
      0,
    );
    assert.strictEqual(
      await count("SELECT COUNT(*) FROM progressions WHERE name = ?", [obsolete]),
      0,
    );
    for (const table of [
      "achievement_criterias",
      "achievement_labels",
      "achievement_requirements",
    ]) {
      assert.strictEqual(await count(`SELECT COUNT(*) FROM ${table}`), 0, table);
    }
  });

  test("activate should not create achievements for obsolete progressions", async () => {
    await db_init.activate();
    for (const name of db_init.OBSOLETE_PROGRESSIONS) {
      assert.strictEqual(
        await count("SELECT COUNT(*) FROM progressions WHERE name = ?", [name]),
        0,
      );
      assert.ok(
        !catalog
          .all()
          .some((entry) => entry.criteria.some((c) => c.progression === name)),
      );
    }
    assert.ok(
      !catalog.all().some((entry) => entry.title.startsWith("Snippets Master ")),
    );
  });

  test("activate should keep the unlock state of the catalog an older version stored", async () => {
    // An older version sharing the database seeded its catalog, with a
    // tier unlocked, including tiers of a template this version defines
    await storeOlderVersionChain(constants.criteria.FILES_CREATED, "Creator", [2]);

    await db_init.activate();

    const db = await db_model.getDB();
    assert.deepStrictEqual(
      db.exec("SELECT title, achieved, achievedAt FROM achievements")[0].values,
      [["Creator 2", 1, "2025-01-01T00:00:00.000Z"]],
      "Only the unlocked row is kept",
    );
    const creator2 = findByTitle("Creator 2");
    assert.ok(creator2);
    assert.strictEqual(catalog.isAchieved(creator2), true);
    assert.strictEqual(catalog.achievedAt(creator2), "2025-01-01T00:00:00.000Z");
    const creator1 = findByTitle("Creator 1");
    assert.ok(creator1);
    assert.strictEqual(catalog.isAchieved(creator1), false);
  });

  test("syncDefaultProgressions should recreate a missing default progression", async () => {
    const db = await db_model.getDB();
    db.run("DELETE FROM progressions WHERE name = ?", [constants.criteria.PUSHES]);

    assert.strictEqual(await db_init.syncDefaultProgressions(), 1);
    const [pushes] = await Progression.getProgressions({
      name: constants.criteria.PUSHES,
    });
    assert.strictEqual(pushes?.value, 0);
    assert.strictEqual(await db_init.syncDefaultProgressions(), 0);
  });

  test("unlocked achievements and counted progressions should survive a restart", async () => {
    const creator1 = findByTitle("Creator 1");
    assert.ok(creator1);
    await Achievement.updateAchievedFromId(creator1.id);
    await Progression.addValue({ name: constants.criteria.LINES_OF_CODE }, 7);

    await restart();

    const reloaded = findByTitle("Creator 1");
    assert.ok(reloaded);
    assert.strictEqual(catalog.isAchieved(reloaded), true);
    const [linesOfCode] = await Progression.getProgressions({
      name: constants.criteria.LINES_OF_CODE,
    });
    assert.strictEqual(linesOfCode?.value, 7);
  });

  test("locking an achievement again should remove its row", async () => {
    const creator1 = findByTitle("Creator 1");
    assert.ok(creator1);
    await Achievement.updateAchievedFromId(creator1.id);
    await Achievement.updateAchievedFromId(creator1.id, false);

    assert.strictEqual(catalog.isAchieved(creator1), false);
    assert.strictEqual(await count("SELECT COUNT(*) FROM achievements"), 0);
  });

  test("no tracked criteria should be listed as obsolete", () => {
    // It would be deleted, with its progress, on every startup
    const tracked = new Set<string>(Object.values(constants.criteria));
    assert.deepStrictEqual(
      db_init.OBSOLETE_PROGRESSIONS.filter((name) => tracked.has(name)),
      [],
    );
  });
});
