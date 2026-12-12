import * as assert from "assert";
import initSqlJs, { Database } from "sql.js";
import {
  applyMigration,
  SEED_FINGERPRINT_KEY,
} from "../database/model/migrations";

suite("Migrations Test Suite", () => {
  let db: Database;

  setup(async () => {
    const SQL = await initSqlJs();
    db = new SQL.Database();
  });

  teardown(() => {
    db.close();
  });

  test("applyMigration should apply all migrations and update schema_version", async () => {
    await applyMigration(db);

    const res = db.exec("SELECT * FROM schema_version ORDER BY version ASC");

    // Check if table exists and has rows
    assert.strictEqual(
      res.length,
      1,
      "schema_version table should exist and have data"
    );
    const rows = res[0].values;

    console.log("Schema Version Rows:", JSON.stringify(rows));

    // We expect the last row to be the latest version
    const lastRow = rows[rows.length - 1];
    const version = lastRow[1]; // version column is 2nd (index 1)

    assert.strictEqual(version, 3, "Database should be at version 3");

    // Verify indexes exist
    const indexes = db.exec(
      "SELECT name FROM sqlite_master WHERE type='index'"
    );
    const indexNames = indexes[0].values.map((v) => v[0]);

    const expectedIndexes = [
      "idx_achievement_criterias_progression_id",
      "idx_achievements_category",
      "idx_achievements_group",
      "idx_achievements_achieved",
      "idx_achievement_labels_label",
      "idx_achievement_requirements_requirement_id",
      "idx_achievements_chain_key",
    ];

    for (const index of expectedIndexes) {
      assert.ok(indexNames.includes(index), `Index ${index} should exist`);
    }
  });

  const achievementColumns = (): string[] => {
    const res = db.exec("PRAGMA table_info(achievements)");
    return res[0].values.map((row) => String(row[1]));
  };

  test("migration 2 should add the chain column and be reversible", async () => {
    await applyMigration(db);
    assert.ok(achievementColumns().includes("chain"));

    await applyMigration(db, 1);
    assert.ok(!achievementColumns().includes("chain"));
    const indexes = db.exec(
      "SELECT name FROM sqlite_master WHERE type='index' AND name = 'idx_achievements_chain_key'"
    );
    assert.strictEqual(indexes.length, 0);

    await applyMigration(db);
    assert.ok(achievementColumns().includes("chain"));
  });

  test("migration 2 should be re-applicable after an older version dropped its schema_version row", async () => {
    await applyMigration(db);
    // An older extension version sharing the database (devcontainers) only
    // knows migration 1: it "downgrades" by deleting the version row while
    // leaving the column in place
    db.run("DELETE FROM schema_version WHERE version = 2");

    await applyMigration(db);
    assert.ok(achievementColumns().includes("chain"));
    const res = db.exec("SELECT MAX(version) FROM schema_version");
    assert.strictEqual(res[0].values[0][0], 3);
  });

  const seedFingerprint = (): unknown =>
    db.exec(`SELECT value FROM meta WHERE key = '${SEED_FINGERPRINT_KEY}'`)[0]
      ?.values[0]?.[0];

  const catalogTriggers = (): string[] =>
    db
      .exec("SELECT name FROM sqlite_master WHERE type = 'trigger'")[0]
      ?.values.map((row) => String(row[0])) ?? [];

  test("migration 3 should add the meta table and catalog triggers and be reversible", async () => {
    await applyMigration(db);
    assert.strictEqual(catalogTriggers().length, 15);

    await applyMigration(db, 2);
    assert.deepStrictEqual(catalogTriggers(), []);
    assert.strictEqual(
      db.exec("SELECT name FROM sqlite_master WHERE name = 'meta'").length,
      0,
    );

    await applyMigration(db);
    assert.strictEqual(catalogTriggers().length, 15);
  });

  test("catalog writes should forget the seed fingerprint, state writes should not", async () => {
    await applyMigration(db);
    const remember = () =>
      db.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, 'fp')", [
        SEED_FINGERPRINT_KEY,
      ]);

    db.run(
      `INSERT INTO achievements (title, icon, category, "group", description, tier, exp, hidden, repeatable)
       VALUES ('T 1', 'I', 'c', 'g', 'd', 0, 1, 0, 0)`,
    );
    db.run(
      "INSERT INTO progressions (name, \"type\", value) VALUES ('p', 'integer', '0')",
    );
    db.run(
      `INSERT INTO achievement_criterias (achievement_id, progression_id, required_value)
       VALUES (1, 1, '10')`,
    );

    // Unlocking an achievement or counting a progression keeps it
    remember();
    db.run("UPDATE achievements SET achieved = 1, achievedAt = 'now'");
    db.run("UPDATE progressions SET value = '5'");
    assert.strictEqual(seedFingerprint(), "fp");

    // What an older version's seeding does (upserts every catalog column)
    // forgets it
    const catalogWrites = [
      `INSERT INTO achievements (title, icon, category, "group", description, tier, exp, hidden, repeatable)
       VALUES ('T 1', 'I', 'c', 'g', 'older description', 0, 1, 0, 0)
       ON CONFLICT(title) DO UPDATE SET description = excluded.description`,
      "UPDATE achievement_criterias SET required_value = '20'",
      "INSERT INTO achievement_labels (achievement_id, label) VALUES (1, 'l')",
      "INSERT INTO progressions (name, \"type\", value) VALUES ('p', 'integer', '0') ON CONFLICT(name) DO UPDATE SET \"type\" = excluded.\"type\"",
      "DELETE FROM achievement_labels",
    ];
    for (const statement of catalogWrites) {
      remember();
      db.run(statement);
      assert.strictEqual(seedFingerprint(), undefined, statement);
    }
  });
});
