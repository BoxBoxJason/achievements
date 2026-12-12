/**
 * Migrations for the database schema, contains the initial schema and any future migrations.
 * Tables are defined here
 *
 * @module migrations
 * @requires sql.js
 * @see logger
 *
 * @author BoxBoxJason
 */
import { Database } from "sql.js";
import logger from "../../utils/logger";

// ==================== TYPES ====================
// Migration object type
interface Migration {
  version: number;
  description: string;
  up: () => void;
  down: () => void;
}

// ==================== MODULE FUNCTIONS ====================

/**
 * Checks whether a table has a given column
 *
 * @param {Database} db - The database to inspect
 * @param {string} table - The table name (trusted, not user input)
 * @param {string} column - The column name
 *
 * @returns {boolean} - True if the column exists
 */
export function hasColumn(
  db: Database,
  table: string,
  column: string,
): boolean {
  const res = db.exec(`PRAGMA table_info(${table})`);
  if (res.length === 0) {
    return false;
  }
  const nameIndex = res[0].columns.indexOf("name");
  return res[0].values.some((row) => row[nameIndex] === column);
}

/**
 * Key of the meta row holding the fingerprint of the seeded catalog
 * (default progressions and achievements), see db_init.activate
 */
export const SEED_FINGERPRINT_KEY = "seed_fingerprint";

/**
 * Triggers forgetting the seeded catalog fingerprint whenever the catalog is
 * written outside of the seeding. Triggers live in the database file, so they
 * also fire for an older version of the extension sharing the database
 * (devcontainers): it seeds its own catalog on every startup without knowing
 * about the fingerprint, and the next startup of this version must seed again.
 *
 * Only catalog columns are watched: unlocking an achievement (achieved,
 * achievedAt) or counting a progression (value) does not fire them.
 *
 * @returns {{ [name: string]: string }} - CREATE TRIGGER statements, by name
 */
function catalogWriteTriggers(): { [name: string]: string } {
  const forget = `DELETE FROM meta WHERE key = '${SEED_FINGERPRINT_KEY}';`;
  const watched: [string, string, string][] = [
    // [table, short name, watched update columns]
    [
      "achievements",
      "achievements",
      'title, chain, icon, category, "group", description, tier, exp, hidden, repeatable',
    ],
    [
      "achievement_criterias",
      "criterias",
      'achievement_id, progression_id, required_value, "type", comparison_operator',
    ],
    ["achievement_labels", "labels", "achievement_id, label"],
    ["achievement_requirements", "requirements", "achievement_id, requirement_id"],
    ["progressions", "progressions", 'name, "type"'],
  ];
  const triggers: { [name: string]: string } = {};
  for (const [table, short, columns] of watched) {
    triggers[`trg_seed_${short}_insert`] =
      `CREATE TRIGGER trg_seed_${short}_insert AFTER INSERT ON ${table} BEGIN ${forget} END`;
    triggers[`trg_seed_${short}_update`] =
      `CREATE TRIGGER trg_seed_${short}_update AFTER UPDATE OF ${columns} ON ${table} BEGIN ${forget} END`;
    triggers[`trg_seed_${short}_delete`] =
      `CREATE TRIGGER trg_seed_${short}_delete AFTER DELETE ON ${table} BEGIN ${forget} END`;
  }
  return triggers;
}

/**
 * Applies the migration to the database
 *
 * @param {Database} db - The database to apply the migration to
 * @param {number} wantedVersion - The version to migrate to
 *
 * @returns {Promise<void>}
 */
export async function applyMigration(
  db: Database,
  wantedVersion = -1
): Promise<void> {
  const migrations: { [key: number]: Migration } = {
    1: {
      version: 1,
      description: "Initial schema",
      up: () => {
        db.run("BEGIN TRANSACTION");
        try {
          // Database version table
          db.run(
            `
            CREATE TABLE IF NOT EXISTS schema_version (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              version INTEGER UNIQUE NOT NULL,
              applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )`
          );

          // Achievements table
          db.run(
            `
            CREATE TABLE IF NOT EXISTS achievements (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              title TEXT UNIQUE NOT NULL,
              icon TEXT NOT NULL,
              category TEXT NOT NULL,
              "group" TEXT NOT NULL,
              description TEXT NOT NULL,
              tier INTEGER NOT NULL,
              exp INTEGER NOT NULL,
              hidden INTEGER NOT NULL,
              repeatable INTEGER NOT NULL,
              achieved BOOLEAN NOT NULL DEFAULT FALSE,
              achievedAt DATETIME
            )`
          );

          // Achievement labels table
          db.run(
            `
            CREATE TABLE IF NOT EXISTS achievement_labels (
              achievement_id INTEGER NOT NULL,
              label TEXT NOT NULL,
              PRIMARY KEY (achievement_id, label),
              FOREIGN KEY (achievement_id) REFERENCES achievements (id) ON DELETE CASCADE
            )`
          );

          // Achievement criteria table
          db.run(
            `
            CREATE TABLE IF NOT EXISTS achievement_criterias (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            achievement_id INTEGER NOT NULL,
            progression_id INTEGER NOT NULL,
            required_value TEXT NOT NULL,
            "type" TEXT NOT NULL DEFAULT 'number',
            comparison_operator TEXT NOT NULL DEFAULT '>=',
            FOREIGN KEY (achievement_id) REFERENCES achievements (id) ON DELETE CASCADE,
            FOREIGN KEY (progression_id) REFERENCES progressions (id) ON DELETE CASCADE,
            UNIQUE (achievement_id, progression_id)
          )`
          );

          // Achievement requirements table
          db.run(
            `
            CREATE TABLE IF NOT EXISTS achievement_requirements (
              achievement_id INTEGER NOT NULL,
              requirement_id INTEGER NOT NULL,
              PRIMARY KEY (achievement_id, requirement_id),
              FOREIGN KEY (achievement_id) REFERENCES achievements (id) ON DELETE CASCADE,
              FOREIGN KEY (requirement_id) REFERENCES achievements (id) ON DELETE CASCADE,
              UNIQUE (achievement_id, requirement_id)
            )`
          );

          // Progressions table
          db.run(
            `
            CREATE TABLE IF NOT EXISTS progressions (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT UNIQUE NOT NULL,
              "type" TEXT NOT NULL,
              value TEXT NOT NULL
            )`
          );

          // Daily session time spent table
          db.run(
            `
            CREATE TABLE IF NOT EXISTS daily_sessions (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              date TEXT UNIQUE NOT NULL,
              duration INTEGER NOT NULL
            )`
          );

          const indexes_to_create: { [key: string]: string } = {
            // Index for achievement_criterias progression_id (Critical for checkAchievements)
            idx_achievement_criterias_progression_id:
              "achievement_criterias(progression_id)",
            // Index for achievements category filtering (UI)
            idx_achievements_category: "achievements(category)",
            // Index for achievements group filtering (UI)
            idx_achievements_group: 'achievements("group")',
            // Index for achievements achieved filtering (UI)
            idx_achievements_achieved: "achievements(achieved)",
            // Index for achievement_labels filtering (UI)
            idx_achievement_labels_label: "achievement_labels(label)",
            // Index for achievement_requirements requirement_id (Critical for achievable filter)
            idx_achievement_requirements_requirement_id:
              "achievement_requirements(requirement_id)",
          };

          for (const [indexName, indexColumns] of Object.entries(
            indexes_to_create
          )) {
            db.run(
              `CREATE INDEX IF NOT EXISTS ${indexName} ON ${indexColumns}`
            );
          }

          db.run("COMMIT");
        } catch (error) {
          db.run("ROLLBACK");
          throw error;
        }
      },
      down: () => {
        const tables_to_drop = [
          "schema_version",
          "achievements",
          "achievement_requirements",
          "progressions",
          "achievement_criterias",
          "achievement_labels",
          "daily_sessions",
        ];
        const indexes_to_drop = [
          "idx_achievement_criterias_progression_id",
          "idx_achievements_category",
          "idx_achievements_group",
          "idx_achievements_achieved",
          "idx_achievement_labels_label",
          "idx_achievement_requirements_requirement_id",
        ];
        db.run("BEGIN TRANSACTION");
        try {
          for (const index of indexes_to_drop) {
            db.run(`DROP INDEX IF EXISTS ${index}`);
          }
          for (const table of tables_to_drop) {
            db.run(`DROP TABLE IF EXISTS ${table}`);
          }
          db.run("COMMIT");
        } catch (error) {
          db.run("ROLLBACK");
          throw error;
        }
      },
    },
    2: {
      version: 2,
      description: "Add the achievement tier chain key",
      up: () => {
        db.run("BEGIN TRANSACTION");
        try {
          // Idempotent: a database shared with an older version of the
          // extension (devcontainers) can be "downgraded" to version 1 by
          // it without the column being dropped, so it may already exist.
          if (!hasColumn(db, "achievements", "chain")) {
            // Key shared by every tier of a stacking template (its title
            // template, e.g. "Committer %d"). NULL until the templates are
            // re-inserted on startup, readers fall back to the title.
            db.run("ALTER TABLE achievements ADD COLUMN chain TEXT");
          }
          // Readers group and look tiers up by COALESCE(chain, title): a
          // plain index on chain could not serve them
          db.run(
            "CREATE INDEX IF NOT EXISTS idx_achievements_chain_key ON achievements(COALESCE(chain, title))"
          );
          db.run("COMMIT");
        } catch (error) {
          db.run("ROLLBACK");
          throw error;
        }
      },
      down: () => {
        db.run("BEGIN TRANSACTION");
        try {
          db.run("DROP INDEX IF EXISTS idx_achievements_chain_key");
          if (hasColumn(db, "achievements", "chain")) {
            db.run("ALTER TABLE achievements DROP COLUMN chain");
          }
          db.run("COMMIT");
        } catch (error) {
          db.run("ROLLBACK");
          throw error;
        }
      },
    },
    3: {
      version: 3,
      description: "Remember the seeded catalog, forget it on any catalog write",
      up: () => {
        db.run("BEGIN TRANSACTION");
        try {
          db.run(
            `CREATE TABLE IF NOT EXISTS meta (
              key TEXT PRIMARY KEY,
              value TEXT NOT NULL
            )`
          );
          for (const [name, statement] of Object.entries(
            catalogWriteTriggers()
          )) {
            db.run(`DROP TRIGGER IF EXISTS ${name}`);
            db.run(statement);
          }
          db.run("COMMIT");
        } catch (error) {
          db.run("ROLLBACK");
          throw error;
        }
      },
      down: () => {
        db.run("BEGIN TRANSACTION");
        try {
          for (const name of Object.keys(catalogWriteTriggers())) {
            db.run(`DROP TRIGGER IF EXISTS ${name}`);
          }
          db.run("DROP TABLE IF EXISTS meta");
          db.run("COMMIT");
        } catch (error) {
          db.run("ROLLBACK");
          throw error;
        }
      },
    },
  };

  let version = 0;
  try {
    const res = db.exec("SELECT MAX(version) as version FROM schema_version");
    if (res.length > 0 && res[0].values.length > 0) {
      const val = res[0].values[0][0];
      if (typeof val === "number") {
        version = val;
      }
    }
  } catch (error) {
    logger.info(
      `No schema_version table found, creating initial schema: ${
        (error as Error).message
      }`
    );
  }

  // Set wantedVersion to the latest migration if it is set to -1
  if (wantedVersion === -1 && Object.keys(migrations).length > 0) {
    wantedVersion = Math.max(...Object.keys(migrations).map(Number));
  }

  if (version === wantedVersion) {
    logger.info(`Database is at schema version ${wantedVersion}`);
  } else if (version > wantedVersion) {
    logger.info(`Downgrading database from ${version} to ${wantedVersion}`);
    for (let i = version; i > wantedVersion; i--) {
      const migration = migrations[i];
      if (migration) {
        logger.info(
          `Applying migration ${migration.version}: ${migration.description}`
        );
        migration.down();
        db.run("DELETE FROM schema_version WHERE version = ?", [i]);
      }
    }
  } else {
    logger.info(`Upgrading database from ${version} to ${wantedVersion}`);
    for (let i = version + 1; i <= wantedVersion; i++) {
      const migration = migrations[i];
      if (migration) {
        logger.info(
          `Applying migration ${migration.version}: ${migration.description}`
        );
        migration.up();
        db.run(
          `INSERT INTO schema_version (version) VALUES (?)
          ON CONFLICT(version) DO UPDATE SET applied_at = CURRENT_TIMESTAMP`,
          [i]
        );
      }
    }
  }
}
