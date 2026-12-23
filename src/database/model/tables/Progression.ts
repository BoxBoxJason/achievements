/**
 * Progression database model, represents each achievement criteria value
 *
 * Progressions are counted on nearly every editor event (each line typed,
 * each tab switch...), so they are kept in memory: an update is a map
 * write, and only the progressions changed since the last save are written
 * to the database, right before it is exported to disk (see flush()).
 *
 * @class Progression
 * @author: BoxBoxJason
 */

import { db_model } from "../model";
import { Database } from "sql.js";
import { catalog, CatalogAchievement } from "../catalog";
import { castInteger, castReal, compareValues } from "../../../utils/sqlite";

// ==================== TYPES ====================

// Progression dictionary, defines the structure of the progression object, always json serializable
interface ProgressionDict {
  id?: number;
  name: string;
  value: string | number | Date | boolean;
  type: string;
}
// Progression row, represents a progression in raw format
interface ProgressionRow {
  id: number;
  name: string;
  value: string;
  type: string;
}
// Progression select request filters, defines the structure of the filters object
export interface ProgressionSelectRequestFilters {
  offset?: number;
  limit?: number;
  name?: string;
  type?: string;
}

// ==================== MODULE VARIABLES ====================

// Every progression, by name, in id order. Values are kept as the text the
// database stores (the value column is TEXT).
let store = new Map<string, ProgressionRow>();
let storeById = new Map<number, ProgressionRow>();
// Progressions changed in memory and not written to the database yet
let dirty = new Set<ProgressionRow>();

/**
 * Represents a progression value for an achievement.
 *
 * @class Progression
 * @property {number} id - The ID of the progression.
 * @property {string} name - The name of the progression.
 * @property {number} value - The value of the progression.
 * @method fromRow - Creates an instance of Progression from a database row.
 * @method fromDB - Retrieves all progressions.
 * @method toRow - Inserts an instance of Progression into the database.
 * @method toDB - Inserts multiple instances of Progression into the database.
 * @method updateValue - Updates the value of the progression.
 * @method addValue - Adds a value to the progression.
 * @method load - Loads the progressions from the database into memory.
 * @method flush - Writes the progressions changed in memory to the database.
 * @default Progression
 */
class Progression {
  public id?: number;
  public name: string;
  public value: string | number | Date | boolean;
  public type: string;

  public static readonly INSERT_QUERY = `INSERT INTO progressions
    (name,value,"type") VALUES (?,?,?)
    ON CONFLICT(name) DO UPDATE SET
      "type" = excluded."type"`;

  constructor(data: ProgressionDict) {
    this.id = data.id;
    this.name = data.name;
    this.value = data.value ?? 0;
    this.type = data.type || "number";
  }

  // ==================== MEMORY ====================

  /**
   * Loads every progression from the database into memory, replacing what
   * was there. Called on activation, and after the progressions table was
   * written with SQL (seeding, inserts).
   *
   * @memberof Progression
   * @method load
   * @static
   *
   * @param {Database} db - The database
   */
  static load(db: Database): void {
    store = new Map();
    storeById = new Map();
    dirty = new Set();
    let rows: { id: number; name: string; value: unknown; type: string }[];
    try {
      rows = db_model.getAll(
        db,
        'SELECT id, name, value, "type" FROM progressions ORDER BY id',
      );
    } catch {
      // A read-only window can open a database without any table yet
      return;
    }
    for (const row of rows) {
      const progression: ProgressionRow = {
        id: Number(row.id),
        name: row.name,
        value: String(row.value),
        type: row.type,
      };
      store.set(progression.name, progression);
      storeById.set(progression.id, progression);
    }
  }

  /**
   * Writes the progressions changed in memory to the database. Called right
   * before the database is exported, and before SQL writes to the table.
   *
   * @memberof Progression
   * @method flush
   * @static
   *
   * @param {Database} db - The database
   *
   * @see _proofs/Proofs/Database/Progression/Store.lean
   */
  static flush(db: Database): void {
    if (dirty.size === 0) {
      return;
    }
    const statement = db.prepare("UPDATE progressions SET value = ? WHERE id = ?");
    db.run("BEGIN TRANSACTION");
    try {
      try {
        for (const progression of dirty) {
          statement.run([progression.value, progression.id]);
        }
      } finally {
        statement.free();
      }
      db.run("COMMIT");
      dirty = new Set();
    } catch (error) {
      db.run("ROLLBACK");
      throw error;
    }
  }

  /**
   * Forget every progression held in memory. Used for testing.
   * @internal
   */
  static _resetState(): void {
    store = new Map();
    storeById = new Map();
    dirty = new Set();
  }

  // ==================== FROM methods ====================

  /**
   * Creates an instance of Progression from a database row.
   *
   * @memberof Progression
   * @method fromRow
   * @static
   *
   * @param {any} row - The database row to create an instance from.
   * @returns {Progression} - An instance of Progression.
   */
  static fromRow(row: ProgressionRow): Progression {
    let value = row.value as string | number | Date | boolean;
    switch (row.type) {
      case "string":
      case "text":
        value = row.value.toString();
        break;
      case "number":
      case "integer":
      case "float":
        value = Number(row.value);
        break;
      case "date":
      case "datetime":
        value = new Date(row.value);
        break;
      case "boolean":
        value = row.value === "1" || row.value === "true";
        break;
    }
    return new Progression({
      id: row.id,
      name: row.name,
      value,
      type: row.type,
    });
  }

  /**
   * Retrieves all progressions.
   *
   * @memberof Progression
   * @method fromDB
   * @static
   *
   * @returns {Promise<Progression[]>} - An array of all progressions.
   */
  static async fromDB(): Promise<Progression[]> {
    return Progression.getProgressions({});
  }

  // ==================== TO methods ====================

  /**
   * Converts a progression value to what the database stores
   *
   * @param {string | number | Date | boolean} value - The value
   * @returns {number | string} - The stored value
   */
  private static toStoredValue(
    value: string | number | Date | boolean,
  ): number | string {
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    return value;
  }

  /**
   * Inserts an instance of Progression into the database.
   *
   * @memberof Progression
   * @method toRow
   *
   * @returns {Promise<void>}
   */
  async toRow(): Promise<void> {
    const db = await db_model.getDB();
    Progression.flush(db);

    const statement = db.prepare(Progression.INSERT_QUERY);
    try {
      statement.run([
        this.name,
        Progression.toStoredValue(this.value),
        this.type,
      ]);
    } finally {
      statement.free();
    }
    db_model.scheduleSave();
    Progression.load(db);
    this.id = store.get(this.name)?.id;
  }

  /**
   * Inserts multiple instances of Progression into the database.
   *
   * @memberof Progression
   * @method toDB
   * @static
   *
   * @param {Progression[]} progressions - An array of Progression instances to insert.
   * @returns {Promise<void>}
   */
  static async toDB(progressions: Progression[]): Promise<void> {
    const db = await db_model.getDB();
    Progression.flush(db);
    const statement = db.prepare(Progression.INSERT_QUERY);
    db.run("BEGIN TRANSACTION");
    try {
      try {
        for (const progression of progressions) {
          statement.run([
            progression.name,
            Progression.toStoredValue(progression.value),
            progression.type,
          ]);
        }
      } finally {
        statement.free();
      }
      db.run("COMMIT");
      db_model.scheduleSave();
    } catch (error) {
      db.run("ROLLBACK");
      throw error;
    }
    Progression.load(db);
  }

  // ==================== UPDATE ====================

  /**
   * Achieves achievements related to specific progressions if their criteria are met.
   * Returns an array of newly achieved achievements.
   *
   * Each progression only has a handful of dependent achievements, sorted by
   * required value: the check stops at the first one out of reach.
   * Achievements are unlocked synchronously, so concurrent calls never
   * return the same achievement twice.
   *
   * @memberof Progression
   * @method achieveCompletedAchievements
   * @static
   *
   * @param {number[]} progressionIds - The IDs of the progressions to process.
   * @returns {Promise<{ id: number; title: string; achievedAt: string; exp: number }[]>} - An array of newly achieved achievements.
   *
   * @see _proofs/Proofs/Database/Progression/Dependents.lean
   * @see _proofs/Proofs/Database/Achievement/Unlock.lean
   */
  static async achieveCompletedAchievements(
    progressionIds: number[],
  ): Promise<{ id: number; title: string; achievedAt: string; exp: number }[]> {
    if (progressionIds.length === 0) {
      return []; // No progressions to process
    }
    const db = await db_model.getDB();

    const completed = new Map<number, CatalogAchievement>();
    for (const progressionId of progressionIds) {
      const progression = storeById.get(progressionId);
      if (!progression) {
        continue;
      }
      for (const entry of catalog.getDependents(progression.name)) {
        if (completed.has(entry.id) || catalog.isAchieved(entry)) {
          continue;
        }
        if (Progression.criteriaMet(entry)) {
          completed.set(entry.id, entry);
        } else if (entry.criteria.length === 1) {
          // The next ones require even more of this progression
          break;
        }
      }
    }

    // ISO-8601, to match the format used by Achievement.updateAchieved
    const achievedAt = new Date().toISOString();
    const rows: { id: number; title: string; achievedAt: string; exp: number }[] =
      [];
    for (const entry of [...completed.values()].sort((a, b) => a.id - b.id)) {
      catalog.unlock(db, entry, achievedAt);
      rows.push({
        id: entry.id,
        title: entry.title,
        achievedAt,
        exp: entry.exp,
      });
    }
    return rows;
  }

  /**
   * Whether every criterion of an achievement is met. Criteria are "at
   * least" requirements, compared as real numbers. A progression that does
   * not exist never meets a criterion.
   *
   * @param {CatalogAchievement} entry - The achievement
   * @returns {boolean} - Whether it is completed
   */
  private static criteriaMet(entry: CatalogAchievement): boolean {
    return entry.criteria.every((criterion) => {
      const progression = store.get(criterion.progression);
      return (
        progression !== undefined &&
        castReal(progression.value) >= criterion.required
      );
    });
  }

  /**
   * Selects the progressions an update applies to
   *
   * @param {ProgressionSelectRequestFilters} filters - The filters (name, or else type)
   * @returns {ProgressionRow[]} - The progressions
   */
  private static selectForUpdate(
    filters: ProgressionSelectRequestFilters,
  ): ProgressionRow[] {
    if (filters.name) {
      const progression = store.get(filters.name);
      return progression ? [progression] : [];
    }
    if (filters.type) {
      return [...store.values()].filter((p) => p.type === filters.type);
    }
    throw new Error("No filters provided");
  }

  /**
   * Computes a progression value increased by an amount. An integer type
   * truncates the stored value first.
   *
   * @param {Database} db - The database, for date arithmetic
   * @param {ProgressionRow} progression - The progression
   * @param {number | string} increase - The amount (a DATETIME modifier for dates)
   * @returns {string} - The new stored value
   */
  private static increased(
    db: Database,
    progression: ProgressionRow,
    increase: number | string,
  ): string {
    const amount =
      typeof increase === "number" ? increase : castReal(String(increase));
    switch (progression.type) {
      case "number":
      case "integer":
        return String(castInteger(progression.value) + amount);
      case "float":
        return String(castReal(progression.value) + amount);
      case "date":
      case "datetime": {
        const result = db.exec("SELECT DATETIME(?, ?)", [
          progression.value,
          String(increase),
        ])[0]?.values[0]?.[0];
        if (result === null || result === undefined) {
          throw new Error("NOT NULL constraint failed: progressions.value");
        }
        return String(result);
      }
      default:
        // Other types cannot be increased
        throw new Error("NOT NULL constraint failed: progressions.value");
    }
  }

  /**
   * Adds a value to the progression.
   *
   * @memberof Progression
   * @method increaseValue
   *
   * @param {number} value - The value to add to the progression.
   * @returns {Promise<{[key: string]: any}[]>} - An array of updated progressions
   */
  static async addValue(
    filters: ProgressionSelectRequestFilters,
    value: number | string = 1,
  ): Promise<{ id: number }[]> {
    const db = await db_model.getDB();
    const progressions = Progression.selectForUpdate(filters);
    // Computed before any is changed: one failure updates none
    const values = progressions.map((progression) =>
      Progression.increased(db, progression, value),
    );
    progressions.forEach((progression, index) =>
      Progression.store(progression, values[index]),
    );
    return progressions.map((progression) => ({ id: progression.id }));
  }

  /**
   * Stores a progression's value and schedules a save, unless it is unchanged.
   *
   * @param progression - The progression
   * @param value - The new stored value
   */
  private static store(progression: ProgressionRow, value: string): void {
    if (progression.value === value) {
      return;
    }
    progression.value = value;
    dirty.add(progression);
    db_model.scheduleSave();
  }

  /**
   * Whether a progression's stored value is lower than a new value.
   * Numeric types (number, integer, float) compare as real numbers, the
   * others as text.
   *
   * @param {ProgressionRow} progression - The progression
   * @param {string} value - The new value
   * @returns {boolean} - Whether the stored value is lower
   */
  private static isLower(progression: ProgressionRow, value: string): boolean {
    switch (progression.type) {
      case "number":
      case "integer":
      case "float":
        return castReal(progression.value) < castReal(value);
      default:
        return compareValues(progression.value, value) < 0;
    }
  }

  /**
   * Updates the value of progressions that match the given filter
   *
   * @memberof Progression
   * @method updateValue
   * @static
   *
   * @param {ProgressionSelectRequestFilters} filters - The filters to apply to the query.
   * @param {string} value - The new value of the progression.
   * @param {boolean} maximize - Only update the progressions whose value is lower
   * @returns {Promise<{ id: number }[]>} - The updated progressions
   */
  static async updateValue(
    filters: ProgressionSelectRequestFilters,
    value: string,
    maximize = false,
  ): Promise<{ id: number }[]> {
    await db_model.getDB();
    const progressions = Progression.selectForUpdate(filters).filter(
      (progression) => !maximize || Progression.isLower(progression, value),
    );
    for (const progression of progressions) {
      Progression.store(progression, value);
    }
    return progressions.map((progression) => ({ id: progression.id }));
  }

  // ==================== GET ====================

  /**
   * Retrieves progressions with the given filters.
   *
   * @memberof Progression
   * @method getProgressionsRawFormat
   * @static
   *
   * @param {ProgressionSelectRequestFilters} filters - The filters to apply to the query.
   * @returns {Promise<ProgressionRow[]>} - An array of progressions in raw format.
   */
  static async getProgressionsRawFormat(
    filters: ProgressionSelectRequestFilters,
  ): Promise<ProgressionRow[]> {
    await db_model.getDB();
    let rows = [...store.values()];
    if (filters.name) {
      rows = rows.filter((row) => row.name === filters.name);
    }
    if (filters.type) {
      rows = rows.filter((row) => row.type === filters.type);
    }
    const start = filters.offset || 0;
    const end =
      filters.limit === undefined ? undefined : start + filters.limit;
    return rows.slice(start, end).map((row) => ({ ...row }));
  }

  /**
   * Retrieves progressions with the given filters.
   *
   * @memberof Progression
   * @method getProgressions
   * @static
   *
   * @param {ProgressionSelectRequestFilters} filters - The filters to apply to the query.
   * @returns {Promise<Progression[]>} - An array of progressions.
   */
  static async getProgressions(
    filters: ProgressionSelectRequestFilters,
  ): Promise<Progression[]> {
    const rows = await Progression.getProgressionsRawFormat(filters);
    return rows.map((row) => Progression.fromRow(row));
  }
}

export default Progression;
