/** Time spent listeners. */

import * as vscode from "vscode";
import { DailySession } from "../database/model/tables/DailySession";
import { TimeSpentController } from "../database/controller/timespent";
import { db_model } from "../database/model/model";
import { ProgressionController } from "../database/controller/progressions";
import Progression from "../database/model/tables/Progression";
import logger from "../utils/logger";
import { config } from "../config/config";
import { constants } from "../constants";

// Local hours, start inclusive, end exclusive
const NIGHT_OWL_START_HOUR = 0;
const NIGHT_OWL_END_HOUR = 4;
const EARLY_BIRD_START_HOUR = 5;
const EARLY_BIRD_END_HOUR = 7;

/**
 * Whole seconds between two dates, 0 when the clock stepped back.
 *
 * @see _proofs/Proofs/Database/Time/Windows.lean
 */
function elapsedSeconds(start: Date, end: Date): number {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
}

export namespace timeListeners {
  let sessionStart: Date | undefined = undefined;
  let dailySession: DailySession | undefined = undefined;
  let autoSaveInterval: ReturnType<typeof setInterval> | undefined = undefined;
  let recomputeInterval: ReturnType<typeof setInterval> | undefined =
    undefined;

  /**
   * Adds to the time spent in a remote window, if this is one.
   *
   * @param sessionDuration - The session duration in seconds
   */
  export async function trackRemoteTimeSpent(sessionDuration: number): Promise<void> {
    if (vscode.env.remoteName) {
      await ProgressionController.increaseProgression(
        constants.criteria.REMOTE_TIME_SPENT,
        sessionDuration
      );
    }
  }

  /** Registers the listeners and starts the periodic saves. */
  export async function activate(context: vscode.ExtensionContext): Promise<void> {
    if (config.isListenerEnabled(constants.listeners.TIME)) {
      logger.info("Starting time events listeners");

      dailySession = await getCurrentDailySession();
      if (vscode.window.state.focused) {
        sessionStart = new Date();
        await trackTimeOfDaySession(sessionStart);
      }

      vscode.window.onDidChangeWindowState(
        handleWindowStateChange,
        null,
        context.subscriptions
      );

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

  /**
   * Starts a session when the window gains focus, records it when it loses it.
   *
   * @see _proofs/Proofs/Listeners/Time/Focus.lean
   */
  export async function handleWindowStateChange(windowState: vscode.WindowState) {
    if (windowState.focused) {
      // The event also fires when only `active` changes
      const now = new Date();
      sessionStart ??= now;
      await trackTimeOfDaySession(now);
    } else if (sessionStart) {
      dailySession = await getCurrentDailySession();
      const sessionEnd = new Date();
      const sessionDuration = elapsedSeconds(sessionStart, sessionEnd);
      await dailySession.increase(sessionDuration);
      await trackRemoteTimeSpent(sessionDuration);
      sessionStart = undefined;
      await TimeSpentController.updateConnectionStreak();
    }
  }

  /**
   * Counts a session started at night or early in the morning, local time.
   *
   * @param sessionStartDate - The start of the session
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
   * Increases a progression at most once per local calendar day.
   *
   * @param lastDateCriteria - Progression storing the last counted date
   * @param sessionsCriteria - Progression to increase
   * @param sessionStartDate - The start of the session
   *
   * @see _proofs/Proofs/Listeners/Time/OncePerDay.lean
   */
  async function trackTimeOfDaySessionOnce(
    lastDateCriteria: string,
    sessionsCriteria: string,
    sessionStartDate: Date
  ): Promise<void> {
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

  /** Returns the session of the current day, created if needed. */
  async function getCurrentDailySession(): Promise<DailySession> {
    const currentDay = new Date().toISOString().split("T")[0];
    if (dailySession?.date === currentDay) {
      return dailySession;
    }

    return await DailySession.getOrCreate(currentDay, 0);
  }

  /** Records the current session and stops the listeners. */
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
