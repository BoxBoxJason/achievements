/**
 * Progression database model, represents each achievement criteria value
 *
 * @class Progression
 * @author: BoxBoxJason
 */

import { db_model } from "../model";
import { SqlValue } from "sql.js";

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

/**
 * Represents a progression value for an achievement.
 *
 * @class Progression
 * @property {number} id - The ID of the progression.
 * @property {string} name - The name of the progression.
 * @property {number} value - The value of the progression.
 * @method fromRow - Creates an instance of Progression from a database row.
 * @method fromDB - Retrieves all progressions from the database.
 * @method toRow - Inserts an instance of Progression into the database.
 * @method toDB - Inserts multiple instances of Progression into the database.
 * @method updateValue - Updates the value of the progression.
 * @method addValue - Adds a value to the progression.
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
    this.name = data.name;
    this.value = data.value || 0;
    this.type = data.type || "number";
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
        value = Boolean(row.value);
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
   * Retrieves all progressions from the database.
   *
   * @memberof Progression
   * @method fromDB
   * @static
   *
   * @returns {Promise<Progression[]>} - An array of all progressions.
   */
  static async fromDB(): Promise<Progression[]> {
    const db = await db_model.getDB();
    const query = "SELECT * FROM progressions";
    const rows = db_model.getAll<ProgressionRow>(db, query);
    return rows.map((row) => Progression.fromRow(row));
  }

  // ==================== TO methods ====================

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

    const statement = db.prepare(Progression.INSERT_QUERY);
    let value: number | string | null;
    if (this.value instanceof Date) {
      value = this.value.toISOString();
    } else if (typeof this.value === "boolean") {
      value = this.value ? 1 : 0;
    } else {
      value = this.value;
    }
    try {
      statement.run([this.name, value, this.type]);
    } finally {
      statement.free();
    }
    db_model.scheduleSave();

    // Change the id of the instance to the id of the row if it was inserted
    const idRow = db_model.get<{ id: number }>(
      db,
      "SELECT last_insert_rowid() as id",
    );
    if (idRow?.id) {
      this.id = Number(idRow.id);
    }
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
    const statement = db.prepare(Progression.INSERT_QUERY);
    db.run("BEGIN TRANSACTION");
    try {
      try {
        for (const progression of progressions) {
          let value: number | string | null;
          if (progression.value instanceof Date) {
            value = progression.value.toISOString();
          } else if (typeof progression.value === "boolean") {
            value = progression.value ? 1 : 0;
          } else {
            value = progression.value;
          }
          statement.run([progression.name, value, progression.type]);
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
  }

  // ==================== UPDATE ====================

  /**
   * Builds the query that marks as achieved the achievements whose criteria
   * are all met, among those depending on the given progressions.
   *
   * The unary `+` on `ia.achieved` excludes idx_achievements_achieved from
   * index selection, so the query is driven by
   * idx_achievement_criterias_progression_id.
   *
   * @memberof Progression
   * @method achieveCompletedAchievementsQuery
   * @static
   *
   * @param {number} progressionCount - The number of progression ids bound
   * @returns {string} - The query, binding the progression ids then the achievedAt timestamp
   */
  static achieveCompletedAchievementsQuery(progressionCount: number): string {
    return `
      -- Validate and mark achievements related to specific progressions as completed
      WITH valid_achievements AS (
        SELECT DISTINCT ia.id AS achievement_id
        FROM achievement_criterias uc
        JOIN achievements ia ON ia.id = uc.achievement_id
        WHERE uc.progression_id IN (${Array.from(
          { length: progressionCount },
          () => "?",
        ).join(", ")}) -- Only consider updated progressions
          AND +ia.achieved = FALSE
          -- Every criterion of the achievement, on any progression, is met
          AND NOT EXISTS (
            SELECT 1
            FROM achievement_criterias ac
            LEFT JOIN progressions p ON ac.progression_id = p.id
            WHERE ac.achievement_id = ia.id
              AND COALESCE(
                CASE ac.comparison_operator
                  WHEN '=' THEN p.value = ac.required_value
                  WHEN '<' THEN CAST(p.value AS REAL) < CAST(ac.required_value AS REAL)
                  WHEN '>' THEN CAST(p.value AS REAL) > CAST(ac.required_value AS REAL)
                  WHEN '<=' THEN CAST(p.value AS REAL) <= CAST(ac.required_value AS REAL)
                  WHEN '>=' THEN CAST(p.value AS REAL) >= CAST(ac.required_value AS REAL)
                  ELSE 0
                END,
                0
              ) = 0
          )
      )
      UPDATE achievements
      SET achieved = TRUE, achievedAt = ?
      WHERE id IN (SELECT achievement_id FROM valid_achievements)
      RETURNING id, title, achievedAt, exp;
    `;
  }

  /**
   * Achieves achievements related to specific progressions if their criteria are met.
   * Returns an array of newly achieved achievements.
   *
   * @memberof Progression
   * @method achieveCompletedAchievements
   * @static
   *
   * @param {number[]} progressionIds - The IDs of the progressions to process.
   * @returns {Promise<{ id: number; title: string; achievedAt: string; exp: number }[]>} - An array of newly achieved achievements.
   */
  static async achieveCompletedAchievements(
    progressionIds: number[],
  ): Promise<{ id: number; title: string; achievedAt: string; exp: number }[]> {
    if (progressionIds.length === 0) {
      return []; // No progressions to process
    }

    const db = await db_model.getDB();

    // Pass the progressionIds and the achievedAt timestamp (ISO-8601, to
    // match the format used by the JS-side updateAchieved path) as
    // parameters to the query, in the order their placeholders appear.
    const achievedAt = new Date().toISOString();
    const rows = db_model.getAll(
      db,
      Progression.achieveCompletedAchievementsQuery(progressionIds.length),
      [...progressionIds, achievedAt],
    ) as {
      id: number;
      title: string;
      achievedAt: string;
      exp: number;
    }[];
    db_model.scheduleSave();
    return rows;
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
    const ADD_VALUE_QUERY = `
      UPDATE progressions
      SET value =
        CASE
          WHEN value IS NULL THEN ?
          WHEN "type" = 'number' THEN CAST(value AS INTEGER) + ?
          WHEN "type" = 'integer' THEN CAST(value AS INTEGER) + ?
          WHEN "type" = 'float' THEN CAST(value AS FLOAT) + ?
          WHEN "type" = 'date' THEN DATETIME(value, ?)
          WHEN "type" = 'datetime' THEN DATETIME(value, ?)
          ELSE NULL
        END
      WHERE SELECTOR_PLACEHOLDER
      RETURNING id;
      `;

    const db = await db_model.getDB();
    const [selectorColumn, selectorValue] = parseUpdateFilters(filters);

    const rows = db_model.getAll(
      db,
      ADD_VALUE_QUERY.replace("SELECTOR_PLACEHOLDER", selectorColumn),
      [value, value, value, value, value, value, selectorValue],
    ) as {
      id: number;
    }[];
    db_model.scheduleSave();
    return rows;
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
   * @returns {Promise<AchievementRow[]>} - An array of newly achieved achievements.
   */
  static async updateValue(
    filters: ProgressionSelectRequestFilters,
    value: string,
    maximize = false,
  ): Promise<{ id: number }[]> {
    const UPDATE_VALUE_QUERY = maximize
      ? `
      UPDATE progressions
      SET value = ?
      WHERE SELECTOR_PLACEHOLDER AND value < ?
      RETURNING id;
      `
      : `
      UPDATE progressions
      SET value = ?
      WHERE SELECTOR_PLACEHOLDER
      RETURNING id;
      `;
    const [selectorColumn, selectorValue] = parseUpdateFilters(filters);
    const query = UPDATE_VALUE_QUERY.replace(
      "SELECTOR_PLACEHOLDER",
      selectorColumn,
    );

    const db = await db_model.getDB();
    const rows = db_model.getAll(
      db,
      query,
      maximize ? [value, selectorValue, value] : [value, selectorValue],
    ) as { id: number }[];
    db_model.scheduleSave();
    return rows;
  }

  // ==================== GET ====================

  /**
   * Retrieves progressions from the database with the given filters.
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
    const db = await db_model.getDB();
    let query = "SELECT * FROM progressions";
    const where: string[] = [];
    const values: SqlValue[] = [];

    if (filters.name) {
      where.push("name = ?");
      values.push(filters.name);
    }

    if (filters.type) {
      where.push("type = ?");
      values.push(filters.type);
    }

    if (where.length > 0) {
      query += ` WHERE ${where.join(" AND ")}`;
    }

    if (filters.limit) {
      query += " LIMIT ?";
      values.push(filters.limit);
    }

    if (filters.offset) {
      query += " OFFSET ?";
      values.push(filters.offset);
    }

    return db_model.getAll<ProgressionRow>(db, query, values);
  }

  /**
   * Retrieves progressions from the database with the given filters.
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

function parseUpdateFilters(
  filters: ProgressionSelectRequestFilters,
): [string, string] {
  let selectorValue: string;
  let selectorColumn: string;
  if (filters.name) {
    selectorColumn = " name = ?";
    selectorValue = filters.name;
  } else if (filters.type) {
    selectorColumn = " type = ?";
    selectorValue = filters.type;
  } else {
    throw new Error("No filters provided");
  }
  return [selectorColumn, selectorValue];
}

export default Progression;
