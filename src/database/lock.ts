/**
 * Database lock shared by every VS Code window: a single writer, every other
 * instance is read-only.
 *
 * The lock is a JSON marker file created atomically and exclusively, both next
 * to the database and in the temp directory, where earlier versions look for it.
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import * as vscode from "vscode";
import logger from "../utils/logger";

let isReadOnlyMode = false;
let databasePath: string | null = null;
/** Random identifier of the lock held, null when none is. */
let ownToken: string | null = null;
let refreshTimer: ReturnType<typeof setInterval> | null = null;
/** lockTime of the last marker written at each path. */
const lastConfirmedAt = new Map<string, number>();
/** Time source, replaceable in tests. */
let now: () => number = Date.now;

/** Abandoned removal claims stepped over before giving up on a marker. */
const MAX_CLAIMS = 8;
/** Longest encoded database path that fits in a marker file name with its suffix. */
const MAX_ENCODED_PATH_BYTES = 153;
/** Age from which a marker that was not refreshed can be taken over. */
const LOCK_STALE_THRESHOLD_MS = 15000; // 15 seconds
/** Interval between two checks and refreshes of the held markers. */
const LOCK_REFRESH_INTERVAL_MS = 5000; // 5 seconds
/**
 * Age past which a held marker is renewed through the takeover protocol. Must
 * stay well below LOCK_STALE_THRESHOLD_MS.
 */
const LOCK_SAFE_AGE_MS = 10000; // 10 seconds

/** Content of a marker. `pID` and `lockTime` are read by earlier versions. */
interface LockMetadata {
  pID: number;
  lockTime: number;
  token?: string;
  host?: string;
}

/** Host and pid namespace in which a pid is meaningful. */
const PID_SPACE = `${os.hostname()}:${readPidNamespace()}`;

/** Reads the pid namespace on Linux, an empty string elsewhere. */
function readPidNamespace(): string {
  try {
    return fs.readlinkSync("/proc/self/ns/pid");
  } catch {
    return "";
  }
}

/**
 * Database lock manager.
 *
 * @see _proofs/Proofs/Database/Lock/Exclusivity.lean
 */
export namespace db_lock {
  /** Reads the errno code (ENOENT, EEXIST...) of a filesystem error, if any. */
  function errorCode(err: unknown): string | undefined {
    return (err as { code?: string } | null)?.code;
  }

  /**
   * Builds the path of a database's marker in the temp directory. Paths too long
   * for a file name are hashed.
   *
   * @see _proofs/Proofs/Database/Lock/FileName.lean
   */
  export function getLockFilePath(dbPath: string): string {
    const tmpDir = os.tmpdir();
    const dbPathHash =
      Buffer.byteLength(dbPath) <= MAX_ENCODED_PATH_BYTES
        ? Buffer.from(dbPath).toString("base64url")
        : `sha256-${crypto.createHash("sha256").update(dbPath).digest("hex")}`;
    return path.join(tmpDir, `achievements-db-${dbPathHash}.lock`);
  }

  /**
   * Lists the markers to hold for a database: the one next to it, then the one in
   * the temp directory.
   *
   * @see _proofs/Proofs/Database/Lock/Exclusivity.lean
   */
  function lockPaths(dbPath: string): string[] {
    return [`${dbPath}.lock`, getLockFilePath(dbPath)];
  }

  /** Parses the contents of a marker, null when they are not valid. */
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

  /** Reads the marker at a path, null when it is missing or unreadable. */
  function readLockFile(lockPath: string): LockMetadata | null {
    try {
      return parseLockMetadata(fs.readFileSync(lockPath, "utf8"));
    } catch {
      return null;
    }
  }

  /** Whether a process may still be running: false only when it is known to be gone. */
  function isProcessAlive(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      // EPERM: the process exists but belongs to another user
      return errorCode(err) !== "ESRCH";
    }
  }

  /**
   * Whether a marker is abandoned and can be taken over.
   *
   * @param lockPath - The marker path
   * @param metadata - The parsed marker, null if it could not be parsed
   */
  function isStale(lockPath: string, metadata: LockMetadata | null): boolean {
    const time = now();
    if (!metadata) {
      // Unparseable: abandoned once it is old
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
      // Other pid space: only the age is meaningful
      return false;
    }
    if (metadata.pID === process.pid) {
      // Earlier activation of this extension host
      return true;
    }
    return !isProcessAlive(metadata.pID);
  }

  /**
   * Writes a marker to a temporary file next to its final path.
   *
   * @param lockPath - The marker path
   * @param token - The lock token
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

  /** Removes a file, logging a failure instead of throwing. */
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
   * Creates a marker atomically.
   *
   * @param lockPath - The marker path
   * @param token - The lock token
   * @returns false when the marker already exists
   */
  function tryCreateLock(lockPath: string, token: string): boolean {
    const { tempPath, lockTime } = writeMarkerFile(lockPath, token);
    let created = false;
    try {
      fs.linkSync(tempPath, lockPath);
      created = true;
    } catch (err) {
      const code = errorCode(err);
      if (code !== "EEXIST") {
        // Filesystem without hard links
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
    // Must not throw: the lock may already be held
    removeQuietly(tempPath);
    if (created) {
      lastConfirmedAt.set(lockPath, lockTime);
    }
    return created;
  }

  /** Reads the contents of a marker, null when it is missing or unreadable. */
  function readRawMarker(lockPath: string): string | null {
    try {
      return fs.readFileSync(lockPath, "utf8");
    } catch {
      return null;
    }
  }

  /**
   * Claims the exclusive right to remove a marker. A claim as old as a stale lock
   * is stepped over.
   *
   * @param base - Claim path prefix, unique to the marker contents
   * @returns The attempt number claimed, null if another instance holds the claim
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
   * Removes a marker if it is the expected one. The marker is never moved.
   *
   * @param lockPath - The marker path
   * @param isExpected - Whether the marker is the one to remove
   * @returns "removed", "missing" if there was none, "kept" if it is another one
   *   or another instance is removing it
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
      // Read again under the claim
      const current = readRawMarker(lockPath);
      if (current !== raw) {
        return current === null ? "missing" : "kept";
      }
      fs.unlinkSync(lockPath);
      removed = true;
      return "removed";
    } finally {
      for (let index = removed ? 0 : attempt; index <= attempt; index++) {
        removeQuietly(`${base}${index}`);
      }
    }
  }

  /**
   * Removes the marker judged stale, and no other.
   *
   * @param lockPath - The marker path
   * @param stale - The marker contents judged stale
   * @returns Whether creation can be retried
   */
  function removeStaleLock(
    lockPath: string,
    stale: LockMetadata | null,
  ): boolean {
    try {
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

  /** Stops the periodic refresh. */
  function stopLockRefresh(): void {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  /**
   * Switches to read-only mode after the lock was lost.
   *
   * @param reason - What went wrong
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
   * Removes the markers still held for a database.
   *
   * @param dbPath - The database path
   * @param token - The lock token
   * @returns Whether a marker was removed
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

  /** Whether every marker is still held. Releases the remaining ones otherwise. */
  function verifyOwnership(): boolean {
    if (!databasePath || !ownToken) {
      return false;
    }
    const dbPath = databasePath;
    const token = ownToken;
    if (lockPaths(dbPath).every((lockPath) => verifyMarker(lockPath, token))) {
      return true;
    }
    removeOwnMarkers(dbPath, token);
    return false;
  }

  /**
   * Whether a marker is still held. One that aged or vanished is renewed when no
   * other instance can have taken it.
   *
   * @param lockPath - The marker path
   * @param token - The lock token
   */
  function verifyMarker(lockPath: string, token: string): boolean {
    const metadata = readLockFile(lockPath);
    if (metadata?.token === token) {
      if (now() - metadata.lockTime <= LOCK_SAFE_AGE_MS) {
        return true;
      }
      // Another instance may be taking it over: remove it and compete for a new one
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
      // Only a marker that was fresh can be created again: past that age another
      // instance may have taken the lock and written the database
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

  /** Starts the periodic check and refresh of the held markers. */
  function startLockRefresh(): void {
    stopLockRefresh();
    refreshTimer = setInterval(() => {
      // Must stay synchronous: verifyOwnership() guarantees no takeover until then
      if (!verifyOwnership() || !databasePath || !ownToken) {
        return;
      }
      for (const lockPath of lockPaths(databasePath)) {
        let tempPath: string | null = null;
        try {
          const marker = writeMarkerFile(lockPath, ownToken);
          tempPath = marker.tempPath;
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
    refreshTimer.unref();
  }

  /**
   * Creates a marker, taking over an abandoned one.
   *
   * @param lockPath - The marker path
   * @param token - The lock token
   * @returns Whether the marker was created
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
   * Acquires the lock of a database, or switches to read-only mode.
   *
   * @param dbPath - The database path
   * @returns Whether the lock was acquired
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
      logger.error(`Failed to acquire database lock: ${(err as Error).message}`);
      isReadOnlyMode = true;
      vscode.window.showWarningMessage(
        "Achievements: Failed to acquire database lock. Running in read-only mode.",
      );
      return false;
    }
  }

  /** Releases the lock if it is held. */
  export async function releaseLock(): Promise<void> {
    stopLockRefresh();

    if (databasePath && ownToken && removeOwnMarkers(databasePath, ownToken)) {
      logger.info("Database lock released successfully");
    }

    ownToken = null;
    isReadOnlyMode = false;
    databasePath = null;
  }

  /** Whether this instance must not write the database. */
  export function isReadOnly(): boolean {
    return isReadOnlyMode;
  }

  /** Whether the lock is still held. Switches to read-only mode if it is not. */
  export function holdsLock(): boolean {
    return !isReadOnlyMode && verifyOwnership();
  }

  /**
   * Resets the module state.
   *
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
   * Replaces the time source.
   *
   * @internal
   * @param clock - The new time source, undefined to restore Date.now
   */
  export function _setClock(clock?: () => number): void {
    now = clock ?? Date.now;
  }

  /** @internal */
  export const _removeStaleLock = removeStaleLock;
}
