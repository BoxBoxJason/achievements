/**
 * Database lock manager for multi-instance VS Code support
 *
 * Every VS Code window runs its own extension host, and they all share the
 * same database file. sql.js keeps the whole database in memory and rewrites
 * the file on every save, so two writers would not just lose each other's
 * changes: their saves interleave on disk and leave a malformed file behind.
 * This lock guarantees a single writer; every other instance is read-only.
 *
 * The lock is a small JSON marker file, written both next to the database, which
 * every instance sharing it sees, and in the temp directory, where earlier
 * versions look for it. Each is created
 * atomically and exclusively (hard link of a fully written file), so two
 * instances starting at the same time (which is exactly what happens when the
 * extension is upgraded and every window restarts its extension host) can
 * never both believe they own it.
 *
 * @namespace db_lock
 * @author BoxBoxJason
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import * as vscode from "vscode";
import logger from "../utils/logger";

// ================== MODULE VARIABLES ==================
let isReadOnlyMode = false;
let databasePath: string | null = null;
// Random identifier of the lock we hold (null when we do not hold it). The pid
// alone is not enough: the same extension host can activate several times.
let ownToken: string | null = null;
let refreshTimer: ReturnType<typeof setInterval> | null = null;
// lockTime of the last marker we wrote (creation or refresh) at each path. As
// long as it is younger than LOCK_SAFE_AGE_MS, no other instance can have judged our lock
// stale, so nobody else can have written the database in the meantime.
const lastConfirmedAt = new Map<string, number>();
// Time source, replaceable in tests to simulate an event loop stall
let now: () => number = Date.now;

// Lock configuration
// Abandoned removal claims stepped over before giving up on a marker
const MAX_CLAIMS = 8;
// Longest database path whose encoding fits in a file name, along with the
// suffix of the temporary markers
const MAX_ENCODED_PATH_BYTES = 153;
// A lock whose timestamp has not been refreshed within this window is treated as
// abandoned (e.g. left behind by an ungraceful shutdown) and can be taken over.
const LOCK_STALE_THRESHOLD_MS = 15000; // 15 seconds
// How often we rewrite our own lock timestamp so a live lock is never seen as
// stale, and re-check that we still own it (compromised-lock detection).
const LOCK_REFRESH_INTERVAL_MS = 5000; // 5 seconds
// Oldest our own marker may be for us to keep trusting it as-is. Past this
// age (e.g. after the event loop stalled or the machine slept), another
// instance may be about to take the lock over, so we renew it through the
// same exclusive protocol a takeover uses, or give it up. Kept well below
// LOCK_STALE_THRESHOLD_MS so the refresh never races a takeover.
const LOCK_SAFE_AGE_MS = 10000; // 10 seconds

// Content of the lock marker. `pID` and `lockTime` keep the format written by
// earlier versions of the extension (cross-process-lock), so an instance still
// running an older version during an upgrade keeps honouring our lock.
interface LockMetadata {
  pID: number;
  lockTime: number;
  token?: string;
  host?: string;
}

// Where a pid means something: containers sharing a database each have their own
const PID_SPACE = `${os.hostname()}:${readPidNamespace()}`;

/**
 * The identifier of our pid namespace
 *
 * @returns The namespace on Linux, an empty string elsewhere
 */
function readPidNamespace(): string {
  try {
    return fs.readlinkSync("/proc/self/ns/pid");
  } catch {
    return "";
  }
}

/**
 * Database lock manager namespace
 *
 * @namespace db_lock
 * @function acquireLock - Attempts to acquire the database lock
 * @function releaseLock - Releases the database lock
 * @function isReadOnly - Returns whether the extension is in readonly mode
 * @function holdsLock - Verifies that this instance still owns the lock
 * @function getLockFilePath - Returns the lock file path for a database path
 *
 * @see _proofs/Proofs/Database/Lock/Exclusivity.lean
 */
export namespace db_lock {
  /**
   * Extract the errno code (ENOENT, EEXIST...) of a filesystem error.
   *
   * @param err - The caught error
   * @returns The error code, if any
   */
  function errorCode(err: unknown): string | undefined {
    return (err as { code?: string } | null)?.code;
  }

  /**
   * Get the lock file path for a given database path.
   *
   * @param dbPath - The database file path
   * @returns The lock file path
   *
   * @see _proofs/Proofs/Database/Lock/FileName.lean
   */
  export function getLockFilePath(dbPath: string): string {
    // Use os.tmpdir() which works on all platforms (Linux, Windows, macOS)
    // and handles readOnlyRootFs scenarios better
    const tmpDir = os.tmpdir();
    // Create a unique but deterministic name based on the database path
    // Longer paths are hashed. Shorter ones keep the encoding earlier versions
    // use, so both contend for the same lock during an upgrade.
    const dbPathHash =
      Buffer.byteLength(dbPath) <= MAX_ENCODED_PATH_BYTES
        ? Buffer.from(dbPath).toString("base64url")
        : `sha256-${crypto.createHash("sha256").update(dbPath).digest("hex")}`;
    return path.join(tmpDir, `achievements-db-${dbPathHash}.lock`);
  }

  /**
   * The markers to hold for a database: the one every instance sharing the
   * file sees, then the one earlier versions honour.
   *
   * @param dbPath - The database file path
   * @returns The lock file paths
   *
   * @see _proofs/Proofs/Database/Lock/Exclusivity.lean
   */
  function lockPaths(dbPath: string): string[] {
    return [`${dbPath}.lock`, getLockFilePath(dbPath)];
  }

  /**
   * Parse lock marker contents.
   *
   * @param raw - The marker file contents
   * @returns The parsed metadata, or null if it is not a valid marker
   */
  function parseLockMetadata(raw: string): LockMetadata | null {
    try {
      const parsed = JSON.parse(raw) as Partial<LockMetadata>;
      if (
        typeof parsed?.pID === "number" &&
        typeof parsed?.lockTime === "number"
      ) {
        return {
          pID: parsed.pID,
          lockTime: parsed.lockTime,
          token: typeof parsed.token === "string" ? parsed.token : undefined,
          host: typeof parsed.host === "string" ? parsed.host : undefined,
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Read and parse the lock marker at a given path.
   *
   * @param lockPath - The lock file path
   * @returns The parsed metadata, or null if it is missing or unreadable
   */
  function readLockFile(lockPath: string): LockMetadata | null {
    try {
      return parseLockMetadata(fs.readFileSync(lockPath, "utf8"));
    } catch {
      return null;
    }
  }

  /**
   * Whether a process with the given pid is still running on this machine.
   *
   * @param pid - The process id to probe
   * @returns false only when the process is known to be gone
   */
  function isProcessAlive(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      // EPERM means the process exists but belongs to someone else
      return errorCode(err) !== "ESRCH";
    }
  }

  /**
   * Whether an existing lock marker can be taken over.
   *
   * @param lockPath - The lock file path
   * @param metadata - The parsed marker, or null if it could not be parsed
   * @returns true if the lock is abandoned
   */
  function isStale(lockPath: string, metadata: LockMetadata | null): boolean {
    const time = now();
    if (!metadata) {
      // Unparseable marker: either garbage, or an older version caught midway
      // through a (non-atomic) write. Only take it over once it is clearly old.
      try {
        return time - fs.statSync(lockPath).mtimeMs > LOCK_STALE_THRESHOLD_MS;
      } catch {
        return true;
      }
    }
    if (time - metadata.lockTime > LOCK_STALE_THRESHOLD_MS) {
      return true;
    }
    if (metadata.host !== undefined && metadata.host !== PID_SPACE) {
      // Its pid says nothing here: only its age can tell
      return false;
    }
    if (metadata.pID === process.pid) {
      // Left behind by an earlier activation of this same extension host
      return true;
    }
    // The owner crashed or was killed without releasing the lock (e.g. an
    // extension host shut down mid-upgrade): no need to wait for the timeout.
    return !isProcessAlive(metadata.pID);
  }

  /**
   * Write our marker to a private temporary file next to the lock file, so the
   * lock file itself only ever appears or changes with complete contents.
   *
   * @param lockPath - The lock file path
   * @param token - Our lock token
   * @returns The temporary file path and the lockTime written in it
   */
  function writeMarkerFile(
    lockPath: string,
    token: string,
  ): { tempPath: string; lockTime: number } {
    const tempPath = `${lockPath}.${token}.tmp`;
    const metadata: LockMetadata = {
      pID: process.pid,
      lockTime: now(),
      token,
      host: PID_SPACE,
    };
    fs.writeFileSync(tempPath, JSON.stringify(metadata));
    return { tempPath, lockTime: metadata.lockTime };
  }

  /**
   * Remove a file, logging instead of throwing. Used for our own temporary
   * markers: on Windows an antivirus or indexer holding the file open makes
   * the removal fail (EBUSY/EPERM), which must not undo a successful lock
   * operation.
   *
   * @param filePath - The file to remove
   */
  function removeQuietly(filePath: string): void {
    try {
      fs.rmSync(filePath, { force: true });
    } catch (err) {
      logger.debug(
        `Could not remove ${filePath}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Atomically create the lock file, failing if it already exists.
   *
   * @param lockPath - The lock file path
   * @param token - Our lock token
   * @returns true if we created the lock, false if it is already held
   */
  function tryCreateLock(lockPath: string, token: string): boolean {
    const { tempPath, lockTime } = writeMarkerFile(lockPath, token);
    let created = false;
    try {
      // link() is atomic and fails with EEXIST if the target exists, and the
      // marker is published with its full contents at once
      fs.linkSync(tempPath, lockPath);
      created = true;
    } catch (err) {
      const code = errorCode(err);
      if (code !== "EEXIST") {
        // Filesystem without hard links: fall back to an exclusive create
        // (still atomic, but the contents follow the creation)
        logger.debug(`Hard link unavailable for lock (${code}), using O_EXCL`);
        try {
          fs.writeFileSync(lockPath, fs.readFileSync(tempPath), {
            flag: "wx",
          });
          created = true;
        } catch (fallbackErr) {
          if (errorCode(fallbackErr) !== "EEXIST") {
            removeQuietly(tempPath);
            throw fallbackErr;
          }
        }
      }
    }
    // Never throw past this point: the lock may already be ours
    removeQuietly(tempPath);
    if (created) {
      lastConfirmedAt.set(lockPath, lockTime);
    }
    return created;
  }

  /**
   * Read a marker as it is on disk.
   *
   * @param lockPath - The lock file path
   * @returns Its contents, or null if it is missing or unreadable
   */
  function readRawMarker(lockPath: string): string | null {
    try {
      return fs.readFileSync(lockPath, "utf8");
    } catch {
      return null;
    }
  }

  /**
   * Claim the right to remove one marker, so that two instances never act on
   * the same one. A claim left by an instance that died is stepped over once
   * it is as old as a stale lock.
   *
   * @param base - Claim path prefix, unique to the marker contents
   * @returns The attempt number claimed, or null if another instance holds it
   */
  function claimRemoval(base: string): number | null {
    for (let attempt = 0; attempt < MAX_CLAIMS; attempt++) {
      const claimPath = `${base}${attempt}`;
      try {
        fs.writeFileSync(claimPath, "", { flag: "wx" });
        return attempt;
      } catch (err) {
        if (errorCode(err) !== "EEXIST") {
          throw err;
        }
        try {
          const age = now() - fs.statSync(claimPath).mtimeMs;
          if (age <= LOCK_STALE_THRESHOLD_MS) {
            return null;
          }
        } catch {
          return null; // Just released: its holder dealt with the marker
        }
      }
    }
    return null;
  }

  /**
   * Remove a marker if it is the one we expect. It is never moved, so no other
   * instance can create a lock in place of one we end up keeping.
   *
   * @param lockPath - The lock file path
   * @param isExpected - Whether the marker is the one we mean to remove
   * @returns "removed" if the expected marker was removed, "missing" if there
   *   was none, "kept" if it is another one or being removed by someone else
   *
   * @see _proofs/Proofs/Database/Lock/Exclusivity.lean
   */
  function removeMarkerIfExpected(
    lockPath: string,
    isExpected: (marker: LockMetadata | null) => boolean,
  ): "removed" | "missing" | "kept" {
    const raw = readRawMarker(lockPath);
    if (raw === null) {
      return fs.existsSync(lockPath) ? "kept" : "missing";
    }
    if (!isExpected(parseLockMetadata(raw))) {
      return "kept";
    }
    const digest = crypto.createHash("sha256").update(raw).digest("hex");
    const base = `${lockPath}.claim-${digest.slice(0, 12)}-`;
    const attempt = claimRemoval(base);
    if (attempt === null) {
      return "kept";
    }
    let removed = false;
    try {
      // Under the claim: it may have been removed or replaced before we got it
      const current = readRawMarker(lockPath);
      if (current !== raw) {
        return current === null ? "missing" : "kept";
      }
      fs.unlinkSync(lockPath);
      removed = true;
      return "removed";
    } finally {
      // Abandoned claims go once their marker is gone for good
      for (let index = removed ? 0 : attempt; index <= attempt; index++) {
        removeQuietly(`${base}${index}`);
      }
    }
  }

  /**
   * Remove an abandoned lock, making sure we remove the exact marker we judged
   * stale and not a fresh one another instance created in the meantime.
   *
   * @param lockPath - The lock file path
   * @param stale - The marker contents that were judged stale
   * @returns true if the stale lock is gone and creation can be retried
   */
  function removeStaleLock(
    lockPath: string,
    stale: LockMetadata | null,
  ): boolean {
    try {
      // "missing": someone else removed it first, creation decides who wins
      return (
        removeMarkerIfExpected(lockPath, (marker) =>
          stale === null
            ? marker === null
            : marker !== null &&
              marker.pID === stale.pID &&
              marker.lockTime === stale.lockTime &&
              marker.token === stale.token,
        ) !== "kept"
      );
    } catch {
      return false;
    }
  }

  /**
   * Stop the periodic lock refresh timer, if it is running.
   */
  function stopLockRefresh(): void {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  /**
   * Handle the lock being compromised (removed or taken over by another
   * process). Switches the extension to read-only mode.
   *
   * @param reason - Human readable description of what went wrong
   */
  function handleLockCompromised(reason: string): void {
    logger.error(`Database lock was compromised: ${reason}`);
    isReadOnlyMode = true;
    ownToken = null;
    stopLockRefresh();
    vscode.window.showWarningMessage(
      "Achievements: Database lock was lost. Switching to read-only mode.",
    );
  }

  /**
   * Remove the markers we still own.
   *
   * @param dbPath - The database file path
   * @param token - Our lock token
   * @returns true if a marker of ours was removed
   */
  function removeOwnMarkers(dbPath: string, token: string): boolean {
    let removed = false;
    for (const lockPath of lockPaths(dbPath)) {
      try {
        removed =
          removeMarkerIfExpected(
            lockPath,
            (marker) => marker?.token === token,
          ) === "removed" || removed;
      } catch (err) {
        logger.error(
          `Failed to release database lock: ${(err as Error).message}`,
        );
      }
    }
    return removed;
  }

  /**
   * Verify that we still own every marker.
   *
   * @returns true if we hold the lock
   */
  function verifyOwnership(): boolean {
    if (!databasePath || !ownToken) {
      return false;
    }
    const dbPath = databasePath;
    const token = ownToken;
    if (lockPaths(dbPath).every((lockPath) => verifyMarker(lockPath, token))) {
      return true;
    }
    // Do not keep other instances out with the markers we still have
    removeOwnMarkers(dbPath, token);
    return false;
  }

  /**
   * Verify that we still own a marker, and recover it if it vanished (temp
   * directory cleaners, or an older version of the extension deleting markers
   * it does not own).
   *
   * @param lockPath - The lock file path
   * @param token - Our lock token
   * @returns true if we hold the marker
   */
  function verifyMarker(lockPath: string, token: string): boolean {
    const metadata = readLockFile(lockPath);
    if (metadata?.token === token) {
      if (now() - metadata.lockTime <= LOCK_SAFE_AGE_MS) {
        return true;
      }
      // Our marker went (nearly) stale, e.g. the event loop stalled: another
      // instance may be taking it over right now. Renew it the way a takeover
      // would (move it aside, then create a fresh one exclusively), so that
      // exactly one of us ends up with the lock.
      try {
        if (
          removeStaleLock(lockPath, metadata) &&
          tryCreateLock(lockPath, token)
        ) {
          logger.warn("Database lock had gone stale, renewed it");
          return true;
        }
      } catch (err) {
        logger.error(`Failed to renew lock: ${(err as Error).message}`);
      }
      handleLockCompromised("lock went stale and was taken over");
      return false;
    }
    if (!metadata && !fs.existsSync(lockPath)) {
      // A marker that vanished while it was fresh was deleted by a temp
      // directory cleaner or an older version of the extension: nobody else
      // can have owned the database since, so claim it again (atomically, so
      // if anyone else did in the meantime, we lose). If it was already old
      // enough to be taken over, another instance may have taken it, written
      // the database and released it: our in-memory copy is outdated and
      // writing it would erase that instance's changes.
      if (now() - (lastConfirmedAt.get(lockPath) ?? 0) <= LOCK_SAFE_AGE_MS) {
        try {
          if (tryCreateLock(lockPath, token)) {
            logger.warn("Database lock file disappeared, recreated it");
            return true;
          }
        } catch (err) {
          logger.error(`Failed to recreate lock: ${(err as Error).message}`);
        }
      }
      handleLockCompromised("lock file vanished after going stale");
      return false;
    }
    handleLockCompromised(
      metadata
        ? "lock file was taken over by another process"
        : "lock file is unreadable",
    );
    return false;
  }

  /**
   * Start the periodic task that keeps our lock alive: it verifies that we
   * still own the marker and refreshes its timestamp so a live lock is never
   * mistaken for a stale one.
   */
  function startLockRefresh(): void {
    stopLockRefresh();
    refreshTimer = setInterval(() => {
      // verifyOwnership() guarantees our marker is younger than
      // LOCK_SAFE_AGE_MS, so nobody can be taking it over: overwriting it
      // right after (synchronously) cannot replace another instance's lock.
      if (!verifyOwnership() || !databasePath || !ownToken) {
        return;
      }
      for (const lockPath of lockPaths(databasePath)) {
        let tempPath: string | null = null;
        try {
          const marker = writeMarkerFile(lockPath, ownToken);
          tempPath = marker.tempPath;
          // rename() replaces the marker atomically: readers never see it empty
          fs.renameSync(tempPath, lockPath);
          tempPath = null;
          lastConfirmedAt.set(lockPath, marker.lockTime);
        } catch (err) {
          logger.warn(
            `Failed to refresh database lock timestamp: ${(err as Error).message}`,
          );
          if (tempPath) {
            removeQuietly(tempPath);
          }
        }
      }
    }, LOCK_REFRESH_INTERVAL_MS);
    // Don't keep the extension host event loop alive just for this timer.
    refreshTimer.unref();
  }

  /**
   * Create a marker, taking over an abandoned one.
   *
   * @param lockPath - The lock file path
   * @param token - Our lock token
   * @returns true if we created the marker
   */
  function acquireMarker(lockPath: string, token: string): boolean {
    if (tryCreateLock(lockPath, token)) {
      return true;
    }
    const existing = readLockFile(lockPath);
    if (
      isStale(lockPath, existing) &&
      removeStaleLock(lockPath, existing)
    ) {
      logger.info("Taking over an abandoned database lock");
      return tryCreateLock(lockPath, token);
    }
    return false;
  }

  /**
   * Attempts to acquire an exclusive lock on the database.
   * If the lock cannot be acquired, the extension will run in readonly mode.
   *
   * @param dbPath - The path to the database file
   * @returns Promise<boolean> - true if lock acquired (write mode), false if readonly
   */
  export async function acquireLock(dbPath: string): Promise<boolean> {
    stopLockRefresh();
    databasePath = dbPath;
    ownToken = null;
    const token = crypto.randomBytes(12).toString("hex");

    try {
      let acquired = true;
      for (const lockPath of lockPaths(dbPath)) {
        await fs.promises.mkdir(path.dirname(lockPath), { recursive: true });
        logger.debug(`Attempting to acquire database lock at: ${lockPath}`);
        acquired = acquireMarker(lockPath, token);
        if (!acquired) {
          removeOwnMarkers(dbPath, token);
          break;
        }
      }

      if (!acquired) {
        // Another instance has the lock
        logger.warn(
          "Another VS Code instance has the database lock - running in read-only mode",
        );
        isReadOnlyMode = true;
        vscode.window.showWarningMessage(
          "Achievements: Another VS Code instance is using the database. " +
            "This instance will run in read-only mode (achievements won't be tracked).",
        );
        return false;
      }

      ownToken = token;
      isReadOnlyMode = false;
      startLockRefresh();
      logger.info(
        "Database lock acquired successfully - running in write mode",
      );
      return true;
    } catch (err) {
      // Some other error occurred
      logger.error(`Failed to acquire database lock: ${(err as Error).message}`);
      // Default to readonly mode to be safe
      isReadOnlyMode = true;
      vscode.window.showWarningMessage(
        "Achievements: Failed to acquire database lock. Running in read-only mode.",
      );
      return false;
    }
  }

  /**
   * Releases the database lock if it was acquired. A lock owned by another
   * instance is never touched.
   *
   * @returns Promise<void>
   */
  export async function releaseLock(): Promise<void> {
    stopLockRefresh();

    if (databasePath && ownToken && removeOwnMarkers(databasePath, ownToken)) {
      logger.info("Database lock released successfully");
    }

    ownToken = null;
    isReadOnlyMode = false;
    databasePath = null;
  }

  /**
   * Returns whether the extension is running in read-only mode.
   *
   * In readonly mode:
   * - The database can be read but not written to
   * - Listeners should not be activated
   * - Achievements will not be tracked
   *
   * @returns boolean - true if in readonly mode
   */
  export function isReadOnly(): boolean {
    return isReadOnlyMode;
  }

  /**
   * Verify, right before writing the database, that this instance still owns
   * the lock. Switches to read-only mode if it does not.
   *
   * @returns boolean - true if it is safe to write the database
   */
  export function holdsLock(): boolean {
    return !isReadOnlyMode && verifyOwnership();
  }

  /**
   * Check if a database file is currently locked.
   * Useful for testing and diagnostics.
   *
   * @param dbPath - The database file path
   * @returns Promise<boolean> - true if locked
   */
  export async function checkLock(dbPath: string): Promise<boolean> {
    const metadata = readLockFile(getLockFilePath(dbPath));
    if (!metadata) {
      return false;
    }
    // A lock whose timestamp is older than the stale threshold is not live
    return now() - metadata.lockTime <= LOCK_STALE_THRESHOLD_MS;
  }

  /**
   * Force reset the readonly state. Used primarily for testing.
   * @internal
   */
  export function _resetState(): void {
    stopLockRefresh();
    ownToken = null;
    isReadOnlyMode = false;
    databasePath = null;
    lastConfirmedAt.clear();
    now = Date.now;
  }

  /**
   * Replace the time source, to simulate an event loop stall. Used for testing.
   * @internal
   *
   * @param clock - The new time source, or undefined to restore Date.now
   */
  export function _setClock(clock?: () => number): void {
    now = clock ?? Date.now;
  }

  /**
   * Expose the takeover's removal step. Used for testing.
   * @internal
   */
  export const _removeStaleLock = removeStaleLock;
}
