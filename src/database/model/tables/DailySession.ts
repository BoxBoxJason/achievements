import { db_model } from "../model";

export interface DailySessionDict {
  id?: number;
  date: string;
  duration: number;
}

export class DailySession {
  public id?: number;
  public date: string;
  public duration: number;

  private constructor(date: string, duration: number, id?: number) {
    this.date = date;
    this.duration = duration;
    this.id = id;
  }

  static async getOrCreate(date?: string, duration = 0): Promise<DailySession> {
    const dateStr = date || new Date().toISOString().split("T")[0];
    if (!dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) {
      throw new Error("date must be in the format YYYY-MM-DD");
    }
    if (!Number.isInteger(duration) || duration < 0) {
      throw new Error("duration must be a positive integer");
    }

    const db = await db_model.getDB();
    const existingSession = db_model.get<DailySessionDict>(
      db,
      `SELECT * FROM daily_sessions WHERE date = ?`,
      [dateStr],
    );

    if (existingSession) {
      return new DailySession(
        existingSession.date,
        existingSession.duration,
        existingSession.id,
      );
    } else {
      const statement = db.prepare(DailySession.INSERT_QUERY);
      try {
        statement.run([dateStr, duration]);
      } finally {
        statement.free();
      }
      db_model.scheduleSave();

      // Fetch the inserted row back by its unique date, since sql.js's API
      // does not expose the RETURNING clause.
      const newSession = db_model.get<DailySessionDict>(
        db,
        `SELECT * FROM daily_sessions WHERE date = ?`,
        [dateStr],
      );
      if (!newSession) {
        throw new Error("Failed to create daily session");
      }
      return new DailySession(
        newSession.date,
        newSession.duration,
        newSession.id,
      );
    }
  }

  /**
   * Counts the consecutive days with time spent that end on a date
   *
   * @param lastDate - The last day of the run, YYYY-MM-DD
   * @returns The length of the run, 0 when nothing was spent on that day
   */
  static async countConsecutiveDays(lastDate: string): Promise<number> {
    const db = await db_model.getDB();
    const rows = db_model.getAll<{ date: string }>(
      db,
      `SELECT date FROM daily_sessions
      WHERE duration > 0 AND date <= ?
      ORDER BY date DESC`,
      [lastDate],
    );
    const day = new Date(`${lastDate}T00:00:00Z`);
    let count = 0;
    for (const row of rows) {
      if (row.date !== day.toISOString().split("T")[0]) {
        break;
      }
      count++;
      day.setUTCDate(day.getUTCDate() - 1);
    }
    return count;
  }

  public static readonly INSERT_QUERY = `
  INSERT INTO daily_sessions (date, duration) VALUES (?, ?)
  ON CONFLICT(date) DO UPDATE SET duration = duration + excluded.duration`;

  static fromRow(row: DailySessionDict): DailySession {
    return new DailySession(row.date, row.duration, row.id);
  }

  async increase(duration: number): Promise<void> {
    const INCREASE_QUERY = `
    UPDATE daily_sessions
    SET duration = duration + ?
    WHERE date = ?`;

    const db = await db_model.getDB();
    const statement = db.prepare(INCREASE_QUERY);
    try {
      statement.run([duration, this.date]);
    } finally {
      statement.free();
    }
    db_model.scheduleSave();
    this.duration += duration;
  }

  static async getRawSessions(
    firstDate: string,
    lastDate: string,
  ): Promise<DailySessionDict[]> {
    const db = await db_model.getDB();
    return db_model.getAll<DailySessionDict>(
      db,
      `
    SELECT * FROM daily_sessions
    WHERE date BETWEEN ? AND ?
    ORDER BY date`,
      [firstDate, lastDate],
    );
  }

  static async getSessions(
    firstDate: string,
    lastDate: string,
  ): Promise<DailySession[]> {
    const rawSessions = await this.getRawSessions(firstDate, lastDate);
    return rawSessions.map(DailySession.fromRow);
  }

  static async calculateDuration(
    firstDate: string,
    lastDate: string,
  ): Promise<number> {
    const db = await db_model.getDB();
    const res = db_model.get<{ total_duration: number | null }>(
      db,
      `
    SELECT SUM(duration) as total_duration
    FROM daily_sessions
    WHERE date BETWEEN ? AND ?`,
      [firstDate, lastDate],
    );
    return res?.total_duration ?? 0;
  }

  /** @see _proofs/Proofs/Database/Time/Windows.lean */
  static async getStatsSummary(
    today: string,
    twoWeeksAgo: string,
    monthStart: string,
    yearStart: string,
  ): Promise<{
    daily: number;
    twoWeeks: number;
    monthly: number;
    yearly: number;
    total: number;
  }> {
    const db = await db_model.getDB();
    const query = `
      SELECT
        SUM(CASE WHEN date = ? THEN duration ELSE 0 END) as daily,
        SUM(CASE WHEN date >= ? THEN duration ELSE 0 END) as twoWeeks,
        SUM(CASE WHEN date >= ? THEN duration ELSE 0 END) as monthly,
        SUM(CASE WHEN date >= ? THEN duration ELSE 0 END) as yearly,
        SUM(duration) as total
      FROM daily_sessions
    `;
    const result = db_model.get<{
      daily: number | null;
      twoWeeks: number | null;
      monthly: number | null;
      yearly: number | null;
      total: number | null;
    }>(db, query, [today, twoWeeksAgo, monthStart, yearStart]);
    return {
      daily: result?.daily || 0,
      twoWeeks: result?.twoWeeks || 0,
      monthly: result?.monthly || 0,
      yearly: result?.yearly || 0,
      total: result?.total || 0,
    };
  }
}
