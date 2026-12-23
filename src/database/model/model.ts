/** Database connection, persistence and queries. */

import * as crypto from "node:crypto";
import * as path from "node:path";
import * as fs from "node:fs";
import logger from "../../utils/logger";
import * as vscode from "vscode";
import initSqlJs, { Database, SqlJsStatic, SqlValue } from "sql.js";
import { applyMigration } from "./migrations";
import { db_init } from "./init/init";
import { db_lock } from "../lock";
import Progression from "./tables/Progression";
import { catalog } from "./catalog";

let DATABASE_PATH: string;
const DATABASE_FILENAME = "achievements.sqlite";
let DB: Database | null = null;
let SQL: SqlJsStatic | null = null;
// Saves are skipped while set
let isInitializing = false;
const SAVE_DEBOUNCE_MS = 2000;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** Number of mutations announced through scheduleSave(). */
let changeCount = 0;
/** Tail of the queue of saves, which never overlap. */
let saveChain: Promise<void> = Promise.resolve();
/** Suffix of the temporary files saves are written to. */
const TEMP_SUFFIX = ".tmp";
/** Age from which a temporary save file is abandoned. */
const TEMP_FILE_MAX_AGE_MS = 60000;
/** Errors of a rename on Windows while another process has the file open. */
const TRANSIENT_RENAME_ERRORS = new Set(["EPERM", "EACCES", "EBUSY"]);
const RENAME_RETRY_DELAYS_MS = [50, 100, 200, 400, 800];

/** Database module. */
export namespace db_model {
  /**
   * Returns the database connection.
   *
   * @throws When the database is not initialized
   */
  export async function getDB(): Promise<Database> {
    if (!DB) {
      throw new Error("Database not initialized. Call activate() first.");
    }
    return DB;
  }

  /** Whether the database is initialized. */
  export function isReady(): boolean {
    return !isInitializing && DB !== null;
  }

  /**
   * Opens a database file, or a fresh database when the file is damaged. A damaged
   * file is moved aside when writable.
   *
   * @param sql - The sql.js runtime
   * @param buffer - The database file contents
   * @param writable - Whether this instance holds the database lock
   */
  async function loadExistingDatabase(
    sql: SqlJsStatic,
    buffer: Buffer,
    writable: boolean,
  ): Promise<Database> {
    let db: Database | null = null;
    try {
      db = new sql.Database(buffer);
      const result = db.exec("PRAGMA quick_check");
      const status = result[0]?.values[0]?.[0];
      if (status !== "ok") {
        throw new Error(`integrity check returned: ${String(status)}`);
      }
      return db;
    } catch (err) {
      try {
        db?.close();
      } catch {
        // The database is already unusable
      }
      if (writable) {
        await quarantineDatabase((err as Error).message);
      } else {
        logger.warn(
          `Could not read the database (${(err as Error).message}), ` +
            "showing an empty one in this read-only window",
        );
      }
      return new sql.Database();
    }
  }

  /**
   * Moves a damaged database file aside.
   *
   * @param reason - The failure that made the database unusable
   * @throws When the file cannot be moved
   *
   * @see _proofs/Proofs/Database/Persistence/Save.lean
   */
  async function quarantineDatabase(reason: string): Promise<void> {
    const backupPath = `${DATABASE_PATH}.corrupted-${Date.now()}`;
    try {
      await fs.promises.rename(DATABASE_PATH, backupPath);
    } catch (err) {
      throw new Error(
        `the database is damaged (${reason}) and could not be moved aside: ${(err as Error).message}`,
        { cause: err },
      );
    }

    logger.showError(
      `Achievements: the database was damaged (${reason}) and has been reset. ` +
        `The previous file was kept at ${backupPath}.`,
    );
  }

  /**
   * Opens the database.
   *
   * @param context - The extension context
   * @param writable - Whether this instance holds the database lock
   */
  async function init(
    context: vscode.ExtensionContext,
    writable: boolean,
  ): Promise<void> {
    try {
      const wasmPath = path.join(
        context.extensionPath,
        "node_modules",
        "sql.js",
        "dist",
        "sql-wasm.wasm",
      );

      SQL = await initSqlJs({
        locateFile: () => wasmPath,
      });

      let buffer: Buffer | null = null;
      if (fs.existsSync(DATABASE_PATH)) {
        logger.debug(`Loading database from: ${DATABASE_PATH}`);
        buffer = await fs.promises.readFile(DATABASE_PATH);
      }

      if (buffer && buffer.length > 0) {
        DB = await loadExistingDatabase(SQL, buffer, writable);
      } else {
        logger.debug("Creating new database");
        DB = new SQL.Database();
        await saveDB();
      }

      logger.debug("Database initialized successfully");
    } catch (err) {
      logger.showError(
        `Achievements: Failed to initialize database: ${(err as Error).message}`,
      );
      throw err;
    }
  }

  /**
   * Saves the database to disk, after any save in progress. Does nothing in
   * read-only mode or during initialization.
   *
   * @see _proofs/Proofs/Database/Persistence/Save.lean
   */
  export function saveDB(): Promise<void> {
    const run = saveChain.then(writeDatabaseFile, writeDatabaseFile);
    saveChain = run;
    return run;
  }

  /**
   * Exports the database and atomically replaces the file. Must only be called
   * through saveDB().
   */
  async function writeDatabaseFile(): Promise<void> {
    if (isInitializing) {
      logger.debug("Skipping database save - database is still initializing");
      return;
    }

    if (db_lock.isReadOnly()) {
      logger.debug("Skipping database save - running in readonly mode");
      return;
    }

    if (!DB) {
      return;
    }

    if (!db_lock.holdsLock()) {
      logger.warn("Skipping database save - database lock is not held");
      return;
    }

    const tempPath = `${DATABASE_PATH}.${process.pid}-${crypto
      .randomBytes(6)
      .toString("hex")}${TEMP_SUFFIX}`;
    try {
      Progression.flush(DB);
      const buffer = Buffer.from(DB.export());
      const handle = await fs.promises.open(tempPath, "wx");
      try {
        await handle.writeFile(buffer);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await replaceDatabaseFile(tempPath);
    } catch (err) {
      logger.error(`Failed to save database: ${(err as Error).message}`);
      try {
        await fs.promises.rm(tempPath, { force: true });
      } catch {
        // Removed by removeLeftoverTempFiles()
      }
    }
  }

  /**
   * Renames a complete temporary save over the database file, if the lock is still
   * held. Nothing may await between that check and the rename.
   *
   * @param tempPath - The temporary save
   *
   * @see _proofs/Proofs/Database/Lock/Exclusivity.lean
   */
  async function replaceDatabaseFile(tempPath: string): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      if (!db_lock.holdsLock()) {
        throw new Error("the database lock was lost during the save");
      }
      try {
        fs.renameSync(tempPath, DATABASE_PATH);
        return;
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (
          attempt >= RENAME_RETRY_DELAYS_MS.length ||
          !code ||
          !TRANSIENT_RENAME_ERRORS.has(code)
        ) {
          throw err;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, RENAME_RETRY_DELAYS_MS[attempt]),
        );
      }
    }
  }

  /**
   * Removes the abandoned temporary save files. Must only be called while holding
   * the lock.
   */
  async function removeLeftoverTempFiles(): Promise<void> {
    const dir = path.dirname(DATABASE_PATH);
    const prefix = `${path.basename(DATABASE_PATH)}.`;
    try {
      for (const name of await fs.promises.readdir(dir)) {
        if (!name.startsWith(prefix) || !name.endsWith(TEMP_SUFFIX)) {
          continue;
        }
        const filePath = path.join(dir, name);
        const { mtimeMs } = await fs.promises.stat(filePath);
        if (Date.now() - mtimeMs > TEMP_FILE_MAX_AGE_MS) {
          await fs.promises.rm(filePath, { force: true });
        }
      }
    } catch (err) {
      logger.debug(
        `Could not clean up temporary database files: ${(err as Error).message}`,
      );
    }
  }

  /** Schedules a save, shared by every call within SAVE_DEBOUNCE_MS. */
  export function scheduleSave(): void {
    changeCount++;
    if (saveTimer) {
      return;
    }
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveDB().catch((err: unknown) => {
        logger.error(`Failed to run scheduled database save: ${err}`);
      });
    }, SAVE_DEBOUNCE_MS);
  }

  /** Cancels the scheduled save and saves immediately. */
  export async function flushPendingSave(): Promise<void> {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    await saveDB();
  }

  /**
   * Opens the database, creating and migrating it as needed.
   *
   * @param context - The extension context
   * @param dbPath - Database path replacing the default one
   * @returns Whether the database is writable
   */
  export async function activate(
    context: vscode.ExtensionContext,
    dbPath?: string,
  ): Promise<boolean> {
    isInitializing = true;
    let hasLock = false;
    let succeeded = false;

    try {
      const databaseDir = context.globalStorageUri.fsPath;
      await fs.promises.mkdir(databaseDir, { recursive: true });
      DATABASE_PATH = dbPath || path.join(databaseDir, DATABASE_FILENAME);

      hasLock = await db_lock.acquireLock(DATABASE_PATH);

      await init(context, hasLock);

      if (DB) {
        if (hasLock) {
          await removeLeftoverTempFiles();
          await applyMigration(DB);
          await db_init.activate();
        }
        Progression.load(DB);
        catalog.load(DB);
      }
      succeeded = true;
    } catch (err) {
      if (hasLock) {
        hasLock = false;
        await db_lock.releaseLock();
      }
      throw err;
    } finally {
      isInitializing = false;
      if (succeeded && hasLock && DB && !db_lock.isReadOnly()) {
        await saveDB();
      }
    }

    return hasLock;
  }

  /**
   * Saves and closes the database, then releases the lock.
   *
   * @see _proofs/Proofs/Database/Persistence/Save.lean
   */
  export async function deactivate(): Promise<void> {
    isInitializing = false;

    if (DB && !db_lock.isReadOnly()) {
      // Save until no change arrived meanwhile. Nothing may await before close().
      let saved: number;
      do {
        saved = changeCount;
        await flushPendingSave();
      } while (saved !== changeCount);
    }

    if (DB) {
      try {
        DB.close();
        DB = null;
        logger.info("Database connection closed successfully.");
      } catch (err) {
        logger.error(`Failed to close database: ${(err as Error).message}`);
      }
    }

    await db_lock.releaseLock();
  }

  /**
   * Resets the module state.
   *
   * @internal
   */
  export function _resetState(): void {
    isInitializing = false;
    DB = null;
    SQL = null;
    Progression._resetState();
    catalog._resetState();
    saveChain = Promise.resolve();
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  }

  /** Runs statements in a transaction, rolled back when one throws. */
  export function transaction(db: Database, statements: () => void): void {
    db.run("BEGIN TRANSACTION");
    try {
      statements();
      db.run("COMMIT");
    } catch (error) {
      db.run("ROLLBACK");
      throw error;
    }
  }

  /** Returns the first row of a query, null when there is none. */
  export function get<T extends object>(
    db: Database,
    query: string,
    params?: SqlValue[],
  ): T | null {
    const stmt = db.prepare(query);
    try {
      stmt.bind(params);
      let result: T | null = null;
      if (stmt.step()) {
        result = stmt.getAsObject() as T;
      }
      return result;
    } finally {
      stmt.free();
    }
  }

  /** Returns every row of a query. */
  export function getAll<T extends object>(
    db: Database,
    query: string,
    params?: SqlValue[],
  ): T[] {
    const stmt = db.prepare(query);
    try {
      stmt.bind(params);
      const result: T[] = [];
      while (stmt.step()) {
        result.push(stmt.getAsObject() as T);
      }
      return result;
    } finally {
      stmt.free();
    }
  }
}
