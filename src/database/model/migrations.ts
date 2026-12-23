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
 * Triggers deleting the seeded catalog fingerprint on any write to the
 * catalog tables. Updates of achieved, achievedAt and progression values do
 * not fire them.
 *
 * The fingerprint is read by other versions of the extension sharing the
 * database, not by this one.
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

/** Statements creating the initial schema. */
const INITIAL_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS schema_version (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version INTEGER UNIQUE NOT NULL,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS achievements (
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
  )`,
  `CREATE TABLE IF NOT EXISTS achievement_labels (
    achievement_id INTEGER NOT NULL,
    label TEXT NOT NULL,
    PRIMARY KEY (achievement_id, label),
    FOREIGN KEY (achievement_id) REFERENCES achievements (id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS achievement_criterias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    achievement_id INTEGER NOT NULL,
    progression_id INTEGER NOT NULL,
    required_value TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'number',
    comparison_operator TEXT NOT NULL DEFAULT '>=',
    FOREIGN KEY (achievement_id) REFERENCES achievements (id) ON DELETE CASCADE,
    FOREIGN KEY (progression_id) REFERENCES progressions (id) ON DELETE CASCADE,
    UNIQUE (achievement_id, progression_id)
  )`,
  `CREATE TABLE IF NOT EXISTS achievement_requirements (
    achievement_id INTEGER NOT NULL,
    requirement_id INTEGER NOT NULL,
    PRIMARY KEY (achievement_id, requirement_id),
    FOREIGN KEY (achievement_id) REFERENCES achievements (id) ON DELETE CASCADE,
    FOREIGN KEY (requirement_id) REFERENCES achievements (id) ON DELETE CASCADE,
    UNIQUE (achievement_id, requirement_id)
  )`,
  `CREATE TABLE IF NOT EXISTS progressions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    "type" TEXT NOT NULL,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS daily_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT UNIQUE NOT NULL,
    duration INTEGER NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS idx_achievement_criterias_progression_id ON achievement_criterias(progression_id)",
  "CREATE INDEX IF NOT EXISTS idx_achievements_category ON achievements(category)",
  'CREATE INDEX IF NOT EXISTS idx_achievements_group ON achievements("group")',
  "CREATE INDEX IF NOT EXISTS idx_achievements_achieved ON achievements(achieved)",
  "CREATE INDEX IF NOT EXISTS idx_achievement_labels_label ON achievement_labels(label)",
  "CREATE INDEX IF NOT EXISTS idx_achievement_requirements_requirement_id ON achievement_requirements(requirement_id)",
];

/** Schema migrations, the first one reaching version 1. */
const MIGRATIONS: { description: string; up: (db: Database) => void }[] = [
  {
    description: "Initial schema",
    up: (db) => INITIAL_SCHEMA.forEach((statement) => db.run(statement)),
  },
  {
    description: "Add the achievement tier chain key",
    up: (db) => {
      if (!hasColumn(db, "achievements", "chain")) {
        db.run("ALTER TABLE achievements ADD COLUMN chain TEXT");
      }
      db.run(
        "CREATE INDEX IF NOT EXISTS idx_achievements_chain_key ON achievements(COALESCE(chain, title))",
      );
    },
  },
  {
    description: "Remember the seeded catalog, forget it on any catalog write",
    up: (db) => {
      db.run(
        "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
      );
      for (const [name, statement] of Object.entries(catalogWriteTriggers())) {
        db.run(`DROP TRIGGER IF EXISTS ${name}`);
        db.run(statement);
      }
    },
  },
];

/**
 * Reads the schema version of a database.
 *
 * @param db - The database
 * @returns The version, 0 when the schema was never created
 */
function schemaVersion(db: Database): number {
  try {
    const version = db.exec("SELECT MAX(version) FROM schema_version")[0]
      ?.values[0]?.[0];
    return typeof version === "number" ? version : 0;
  } catch (error) {
    logger.info(
      `No schema_version table found, creating initial schema: ${(error as Error).message}`,
    );
    return 0;
  }
}

/**
 * Upgrades a database to the latest schema version. A database written by a
 * newer version of the extension is left as is.
 *
 * @param db - The database
 *
 * @see _proofs/Proofs/Database/Migrations/Upgrade.lean
 */
export async function applyMigration(db: Database): Promise<void> {
  const current = schemaVersion(db);
  logger.info(
    `Database is at schema version ${current}, latest is ${MIGRATIONS.length}`,
  );
  for (let version = current + 1; version <= MIGRATIONS.length; version++) {
    const { description, up } = MIGRATIONS[version - 1];
    logger.info(`Applying migration ${version}: ${description}`);
    db.run("BEGIN TRANSACTION");
    try {
      up(db);
      db.run(
        `INSERT INTO schema_version (version) VALUES (?)
        ON CONFLICT(version) DO UPDATE SET applied_at = CURRENT_TIMESTAMP`,
        [version],
      );
      db.run("COMMIT");
    } catch (error) {
      db.run("ROLLBACK");
      throw error;
    }
  }
}
