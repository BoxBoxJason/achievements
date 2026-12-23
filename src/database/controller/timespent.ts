import { DailySession } from "../model/tables/DailySession";
import { constants } from "../../constants";
import logger from "../../utils/logger";
import { ProgressionController } from "./progressions";
import Progression from "../model/tables/Progression";

const TIME_SPENT_CRITERIA: readonly string[] = [
  constants.criteria.DAILY_TIME_SPENT,
  constants.criteria.TWO_WEEKS_TIME_SPENT,
  constants.criteria.MONTHLY_TIME_SPENT,
  constants.criteria.YEARLY_TIME_SPENT,
  constants.criteria.TOTAL_TIME_SPENT,
];

export namespace TimeSpentController {
  /** Updates the daily, 14 day, monthly, yearly and total time spent. */
  export async function updateTimeSpentFromSessions(): Promise<void> {
    const currentDate = new Date();
    const currentDateString = currentDate.toISOString().split("T")[0];

    // The 14 day window includes today
    const twoWeeksStart = new Date(
      currentDate.getTime() - 13 * 24 * 60 * 60 * 1000,
    );
    const twoWeeksStartString = twoWeeksStart.toISOString().split("T")[0];

    const firstDayOfMonth = new Date(
      Date.UTC(currentDate.getUTCFullYear(), currentDate.getUTCMonth(), 1),
    );
    const firstDayOfMonthString = firstDayOfMonth.toISOString().split("T")[0];

    const firstDayOfYear = new Date(
      Date.UTC(currentDate.getUTCFullYear(), 0, 1),
    );
    const firstDayOfYearString = firstDayOfYear.toISOString().split("T")[0];

    logger.debug("JOB: Updating time spent counters");

    const stats = await DailySession.getStatsSummary(
      currentDateString,
      twoWeeksStartString,
      firstDayOfMonthString,
      firstDayOfYearString,
    );

    await ProgressionController.updateProgressions([
      {
        name: constants.criteria.DAILY_TIME_SPENT,
        value: stats.daily.toString(),
      },
      {
        name: constants.criteria.TWO_WEEKS_TIME_SPENT,
        value: stats.twoWeeks.toString(),
      },
      {
        name: constants.criteria.MONTHLY_TIME_SPENT,
        value: stats.monthly.toString(),
      },
      {
        name: constants.criteria.YEARLY_TIME_SPENT,
        value: stats.yearly.toString(),
      },
      {
        name: constants.criteria.TOTAL_TIME_SPENT,
        value: stats.total.toString(),
      },
    ]);

    logger.debug("JOB: Time spent counters updated");
  }

  /** Reads the time spent counters from progression values by name. */
  export function getTimeSpent(progressions: { [key: string]: number }): {
    [key: string]: number;
  } {
    return Object.fromEntries(
      TIME_SPENT_CRITERIA.map((name) => [name, progressions[name]]),
    );
  }

  /**
   * Updates the connection streak, once per day.
   *
   * @see _proofs/Proofs/Database/Time/Streak.lean
   */
  export async function updateConnectionStreak(): Promise<void> {
    const currentDate = new Date();
    const currentDateString = currentDate.toISOString().split("T")[0];

    const lastStreakDateProgressions = await Progression.getProgressions({
      name: constants.criteria.LAST_STREAK_DATE,
    });
    const lastStreakDateProgression = lastStreakDateProgressions[0];

    if (lastStreakDateProgression?.value === currentDateString) {
      return;
    }

    const todaySession = await DailySession.getOrCreate(currentDateString);
    if (todaySession.duration <= 0) {
      return;
    }

    const currentStreakProgression = (
      await Progression.getProgressions({
        name: constants.criteria.CURRENT_CONNECTION_STREAK,
      })
    )[0];
    const currentStreak = currentStreakProgression
      ? Number.parseInt(String(currentStreakProgression.value)) || 0
      : 0;

    const newStreak =
      await DailySession.countConsecutiveDays(currentDateString);

    await ProgressionController.updateProgression(
      constants.criteria.CURRENT_CONNECTION_STREAK,
      newStreak,
    );

    await ProgressionController.updateProgression(
      constants.criteria.MAX_CONNECTION_STREAK,
      Math.max(newStreak, currentStreak),
      true,
    );

    await ProgressionController.updateProgression(
      constants.criteria.LAST_STREAK_DATE,
      currentDateString,
    );
  }
}
