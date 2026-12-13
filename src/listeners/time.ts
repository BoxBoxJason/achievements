/**
 * Time events listeners for achievements extension
 *
 * @namespace timeListeners
 * @author BoxBoxJason
 */

import * as vscode from "vscode";
import { DailySession } from "../database/model/tables/DailySession";
import { TimeSpentController } from "../database/controller/timespent";
import { db_model } from "../database/model/model";
import { ProgressionController } from "../database/controller/progressions";
import Progression from "../database/model/tables/Progression";
import logger from "../utils/logger";
import { config } from "../config/config";
import { constants } from "../constants";

// Local-time hour ranges (inclusive start, exclusive end) for flavor achievements
const NIGHT_OWL_START_HOUR = 0;
const NIGHT_OWL_END_HOUR = 4;
const EARLY_BIRD_START_HOUR = 5;
const EARLY_BIRD_END_HOUR = 7;

/**
 * Whole seconds between two readings of the wall clock, 0 if it stepped back
 *
 * @see _proofs/Proofs/Database/Time/Windows.lean
 */
function elapsedSeconds(start: Date, end: Date): number {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
}

/**
 * Time related events listeners functions and handlers
 *
 * @namespace timeListeners
 * @function activate - Create time related events listeners
 */
export namespace timeListeners {
  let sessionStart: Date | undefined = undefined;
  let dailySession: DailySession | undefined = undefined;
  let autoSaveInterval: ReturnType<typeof setInterval> | undefined = undefined;
  let recomputeInterval: ReturnType<typeof setInterval> | undefined =
    undefined;

  /**
   * Create time related events listeners
   *
   * @param {vscode.ExtensionContext} context - Extension context
   * @returns {void}
   */
  /**
   * Track time spent connected to a remote / container development window,
   * scoped locally to the current remote environment (vscode.env.remoteName).
   *
   * @param {number} sessionDuration - The session duration in seconds
   * @returns {Promise<void>}
   */
  export async function trackRemoteTimeSpent(sessionDuration: number): Promise<void> {
    if (vscode.env.remoteName) {
      await ProgressionController.increaseProgression(
        constants.criteria.REMOTE_TIME_SPENT,
        sessionDuration
      );
    }
  }

  export async function activate(context: vscode.ExtensionContext): Promise<void> {
    if (config.isListenerEnabled(constants.listeners.TIME)) {
      logger.info("Starting time events listeners");

      dailySession = await getCurrentDailySession();
      // A window activated in the background starts counting once focused
      if (vscode.window.state.focused) {
        sessionStart = new Date();
        await trackTimeOfDaySession(sessionStart);
      }

      // Window focus change event
      vscode.window.onDidChangeWindowState(
        handleWindowStateChange,
        null,
        context.subscriptions
      );

      // Periodic (1 minute) auto save to mitigate data loss
      autoSaveInterval = setInterval(async () => {
        logger.debug("CRONJOB: time spent auto save");
        if (sessionStart && db_model.isReady()) {
          const sessionEnd = new Date();
          const sessionDuration = elapsedSeconds(sessionStart, sessionEnd);
          dailySession = await getCurrentDailySession();
          await dailySession.increase(sessionDuration);
          await trackRemoteTimeSpent(sessionDuration);
          sessionStart = sessionEnd;
          await TimeSpentController.updateConnectionStreak();
        }
      }, 60000);
      context.subscriptions.push({
        dispose: () => clearInterval(autoSaveInterval),
      });

      await TimeSpentController.updateTimeSpentFromSessions();
      // Periodic (15 minutes) recompute of the total time spent
      recomputeInterval = setInterval(async () => {
        logger.debug("CRONJOB: time spent update");
        if (db_model.isReady()) {
          await TimeSpentController.updateTimeSpentFromSessions();
        }
      }, 900000);
      context.subscriptions.push({
        dispose: () => clearInterval(recomputeInterval),
      });

      logger.debug("Time listeners activated");
    } else {
      logger.info("Time events listeners are disabled");
    }
  }

  /** @see _proofs/Proofs/Listeners/Time/Focus.lean */
  export async function handleWindowStateChange(windowState: vscode.WindowState) {
    if (windowState.focused) {
      // The event also fires when only `active` changes: keep the interval
      const now = new Date();
      sessionStart ??= now;
      await trackTimeOfDaySession(now);
    } else if (sessionStart) {
      // Retrieve current daily session
      dailySession = await getCurrentDailySession();
      // Process session duration
      const sessionEnd = new Date();
      const sessionDuration = elapsedSeconds(sessionStart, sessionEnd);
      // Increase daily session duration in the database
      await dailySession.increase(sessionDuration);
      await trackRemoteTimeSpent(sessionDuration);
      sessionStart = undefined;
      await TimeSpentController.updateConnectionStreak();
    }
  }

  /**
   * Track flavor achievements based on the local hour a coding session starts.
   * Exported so tests can call it directly with an arbitrary Date.
   *
   * @param {Date} sessionStartDate - The date/time the session started at
   * @returns {Promise<void>}
   */
  export async function trackTimeOfDaySession(
    sessionStartDate: Date
  ): Promise<void> {
    const hour = sessionStartDate.getHours();
    if (hour >= NIGHT_OWL_START_HOUR && hour < NIGHT_OWL_END_HOUR) {
      await trackTimeOfDaySessionOnce(
        constants.criteria.LAST_NIGHT_OWL_DATE,
        constants.criteria.NIGHT_OWL_SESSIONS,
        sessionStartDate
      );
    } else if (hour >= EARLY_BIRD_START_HOUR && hour < EARLY_BIRD_END_HOUR) {
      await trackTimeOfDaySessionOnce(
        constants.criteria.LAST_EARLY_BIRD_DATE,
        constants.criteria.EARLY_BIRD_SESSIONS,
        sessionStartDate
      );
    }
  }

  /**
   * Increase a time-of-day flavor achievement's progression at most once per
   * calendar day, guarded by a persisted "last tracked date" progression.
   * Prevents the achievement from being awarded multiple times when a window
   * is focused/blurred repeatedly within the same night-owl/early-bird window.
   *
   * @param {string} lastDateCriteria - Criteria name storing the last tracked date
   * @param {string} sessionsCriteria - Criteria name to increase
   * @param {Date} sessionStartDate - The date/time the session started at
   * @returns {Promise<void>}
   *
   * @see _proofs/Proofs/Listeners/Time/OncePerDay.lean
   */
  async function trackTimeOfDaySessionOnce(
    lastDateCriteria: string,
    sessionsCriteria: string,
    sessionStartDate: Date
  ): Promise<void> {
    // The hour windows are local, so the day they are counted on is too
    const currentDateString = [
      sessionStartDate.getFullYear(),
      sessionStartDate.getMonth() + 1,
      sessionStartDate.getDate(),
    ]
      .map((part) => String(part).padStart(2, "0"))
      .join("-");

    const lastDateProgressions = await Progression.getProgressions({
      name: lastDateCriteria,
    });
    const lastDateProgression = lastDateProgressions[0];

    if (lastDateProgression?.value === currentDateString) {
      return;
    }

    await ProgressionController.increaseProgression(sessionsCriteria);
    await ProgressionController.updateProgression(
      lastDateCriteria,
      currentDateString
    );
  }

  /**
   * Get the current daily session, create a new one if none is found
   *
   * @returns {DailySession} - Current daily session
   */
  async function getCurrentDailySession(): Promise<DailySession> {
    const currentDay = new Date().toISOString().split("T")[0];
    if (dailySession?.date === currentDay) {
      return dailySession;
    }

    return await DailySession.getOrCreate(currentDay, 0);
  }

  /**
   * Deactivate time related events listeners, triggered at extension deactivation
   *
   * @returns {void}
   */
  export async function deactivate() {
    logger.debug("Deactivating time listeners");
    if (autoSaveInterval) {
      clearInterval(autoSaveInterval);
      autoSaveInterval = undefined;
    }
    if (recomputeInterval) {
      clearInterval(recomputeInterval);
      recomputeInterval = undefined;
    }
    if (sessionStart) {
      const sessionEnd = new Date();
      const sessionDuration = elapsedSeconds(sessionStart, sessionEnd);
      dailySession = await getCurrentDailySession();
      await dailySession.increase(sessionDuration);
      await trackRemoteTimeSpent(sessionDuration);
      await TimeSpentController.updateConnectionStreak();
    }
    logger.debug("Time listeners deactivated");
  }
}
