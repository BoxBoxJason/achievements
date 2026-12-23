/**
 * Progressions: the counters and values achievements are unlocked from.
 *
 * They are kept in memory. The changed ones are written to the database right
 * before it is exported to disk.
 */

import { db_model } from "../model";
import { Database } from "sql.js";
import { catalog, CatalogAchievement } from "../catalog";
import { castInteger, castReal, compareValues } from "../../../utils/sqlite";

export type ProgressionValue = string | number;

/** A progression as stored: the value column is TEXT. */
interface ProgressionRow {
  id: number;
  name: string;
  value: string;
  type: string;
}

interface ProgressionFilters {
  name?: string;
}

const NUMERIC_TYPES = ["number", "integer"];

/** Every progression, by name, in id order. */
let store = new Map<string, ProgressionRow>();
let storeById = new Map<number, ProgressionRow>();
/** Progressions changed in memory and not written to the database yet. */
let dirty = new Set<ProgressionRow>();

class Progression {
  public id?: number;
  public name: string;
  public value: ProgressionValue;
  public type: string;

  private static readonly INSERT_QUERY = `INSERT INTO progressions
    (name,value,"type") VALUES (?,?,?)
    ON CONFLICT(name) DO UPDATE SET
      "type" = excluded."type"`;

  constructor(data: {
    id?: number;
    name: string;
    value: ProgressionValue;
    type: string;
  }) {
    this.id = data.id;
    this.name = data.name;
    this.value = data.value;
    this.type = data.type;
  }

  /**
   * Replaces the progressions in memory with the ones of a database, none when
   * it has no table yet.
   */
  static load(db: Database): void {
    Progression._resetState();
    let rows: ProgressionRow[];
    try {
      rows = db_model.getAll(
        db,
        'SELECT id, name, value, "type" FROM progressions ORDER BY id',
      );
    } catch {
      return;
    }
    for (const row of rows) {
      const progression = { ...row, value: String(row.value) };
      store.set(progression.name, progression);
      storeById.set(progression.id, progression);
    }
  }

  /**
   * Writes the progressions changed in memory to the database.
   *
   * @see _proofs/Proofs/Database/Progression/Store.lean
   */
  static flush(db: Database): void {
    if (dirty.size === 0) {
      return;
    }
    db_model.transaction(db, () => {
      for (const { id, value } of dirty) {
        db.run("UPDATE progressions SET value = ? WHERE id = ?", [value, id]);
      }
    });
    dirty = new Set();
  }

  /** Clears the progressions in memory. */
  static _resetState(): void {
    store = new Map();
    storeById = new Map();
    dirty = new Set();
  }

  /**
   * Inserts progressions into the database. An existing one keeps its value
   * and only takes the type.
   */
  static async toDB(progressions: Progression[]): Promise<void> {
    const db = await db_model.getDB();
    Progression.flush(db);
    db_model.transaction(db, () => {
      for (const { name, value, type } of progressions) {
        db.run(Progression.INSERT_QUERY, [name, value, type]);
      }
    });
    db_model.scheduleSave();
    Progression.load(db);
  }

  /**
   * Unlocks the achievements completed by progressions.
   *
   * @param progressionIds - The progressions that changed
   * @returns The achievements unlocked, by id
   *
   * @see _proofs/Proofs/Database/Progression/Dependents.lean
   * @see _proofs/Proofs/Database/Achievement/Unlock.lean
   */
  static async achieveCompletedAchievements(
    progressionIds: number[],
  ): Promise<{ id: number; title: string; achievedAt: string; exp: number }[]> {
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

    const achievedAt = new Date().toISOString();
    return [...completed.values()]
      .sort((a, b) => a.id - b.id)
      .map((entry) => {
        catalog.unlock(db, entry, achievedAt);
        return { id: entry.id, title: entry.title, achievedAt, exp: entry.exp };
      });
  }

  /** Whether every progression an achievement depends on reached its requirement. */
  private static criteriaMet(entry: CatalogAchievement): boolean {
    return entry.criteria.every(({ progression, required }) => {
      const stored = store.get(progression);
      return stored !== undefined && castReal(stored.value) >= required;
    });
  }

  /** Stores a progression's value and schedules a save, unless it is unchanged. */
  private static store(progression: ProgressionRow, value: string): void {
    if (progression.value === value) {
      return;
    }
    progression.value = value;
    dirty.add(progression);
    db_model.scheduleSave();
  }

  /**
   * Increases a numeric progression, truncating its stored value first.
   *
   * @param filters - The progression name
   * @param value - The amount
   * @returns The progression updated, none when it does not exist
   * @throws When the progression is not numeric
   */
  static async addValue(
    { name }: { name: string },
    value = 1,
  ): Promise<{ id: number }[]> {
    await db_model.getDB();
    const progression = store.get(name);
    if (!progression) {
      return [];
    }
    if (!NUMERIC_TYPES.includes(progression.type)) {
      throw new Error(`Progression ${name} cannot be increased`);
    }
    Progression.store(
      progression,
      String(castInteger(progression.value) + value),
    );
    return [{ id: progression.id }];
  }

  /** Whether a value is above the stored one, as numbers or as text by type. */
  private static isHigher(progression: ProgressionRow, value: string): boolean {
    return NUMERIC_TYPES.includes(progression.type)
      ? castReal(value) > castReal(progression.value)
      : compareValues(value, progression.value) > 0;
  }

  /**
   * Sets the value of a progression.
   *
   * @param filters - The progression name
   * @param value - The new value
   * @param maximize - Only set a value above the stored one
   * @returns The progression updated, none when it does not exist or is higher
   */
  static async updateValue(
    { name }: { name: string },
    value: string,
    maximize = false,
  ): Promise<{ id: number }[]> {
    await db_model.getDB();
    const progression = store.get(name);
    if (
      !progression ||
      (maximize && !Progression.isHigher(progression, value))
    ) {
      return [];
    }
    Progression.store(progression, value);
    return [{ id: progression.id }];
  }

  /** Reads the progression of a name, or all of them, with their stored values. */
  static async getProgressionsRawFormat({
    name,
  }: ProgressionFilters): Promise<ProgressionRow[]> {
    await db_model.getDB();
    const rows = name === undefined ? [...store.values()] : [store.get(name)];
    return rows.flatMap((row) => (row ? [{ ...row }] : []));
  }

  /** Reads the progression of a name, or all of them. */
  static async getProgressions(
    filters: ProgressionFilters,
  ): Promise<Progression[]> {
    const rows = await Progression.getProgressionsRawFormat(filters);
    return rows.map(
      (row) =>
        new Progression({
          ...row,
          value: NUMERIC_TYPES.includes(row.type)
            ? Number(row.value)
            : row.value,
        }),
    );
  }
}

export default Progression;
