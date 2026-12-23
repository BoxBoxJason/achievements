/** Progression updates, and the awards they lead to. */

import { awardAchievement } from "../../listeners/awarder";
import logger from "../../utils/logger";
import Progression, { ProgressionValue } from "../model/tables/Progression";

/** Progression values by name. */
export type ProgressionDict = Record<string, ProgressionValue>;

export namespace ProgressionController {
  export async function getProgressions(): Promise<ProgressionDict> {
    const progressions = await Progression.getProgressions({});
    return Object.fromEntries(
      progressions.map(({ name, value }) => [name, value]),
    );
  }

  /**
   * Runs an update, then awards the achievements it completes. Failures are
   * logged.
   *
   * @param action - What the update does, for the logs
   * @param update - Runs the update and returns the progressions changed
   */
  async function award(
    action: string,
    update: () => Promise<{ id?: number }[]>,
  ): Promise<void> {
    try {
      const updated = await update();
      const unlocked = await Progression.achieveCompletedAchievements(
        updated.flatMap(({ id }) => id ?? []),
      );
      await Promise.all(
        unlocked.map((achievement) =>
          awardAchievement(achievement).catch((err: unknown) => {
            logger.error(
              `Failed to award achievement "${achievement.title}": ${String(err)}`,
            );
          }),
        ),
      );
    } catch (error) {
      logger.error(`Failed to ${action}: ${(error as Error).message}`);
    }
  }

  /**
   * Awards the achievements whose requirements are already met.
   *
   * @see _proofs/Proofs/Database/Achievement/Completeness.lean
   */
  export function unlockCompletedAchievements(): Promise<void> {
    return award("unlock completed achievements", () =>
      Progression.getProgressions({}),
    );
  }

  export function increaseProgression(
    name: string,
    increase = 1,
  ): Promise<void> {
    return award("increase progression", () =>
      Progression.addValue({ name }, increase),
    );
  }

  /** Sets a progression, only to a higher value with `maximize`. */
  export function updateProgression(
    name: string,
    value: ProgressionValue,
    maximize = false,
  ): Promise<void> {
    return updateProgressions([{ name, value, maximize }]);
  }

  export function updateProgressions(
    updates: { name: string; value: ProgressionValue; maximize?: boolean }[],
  ): Promise<void> {
    return award("update progressions", async () => {
      const updated: { id: number }[] = [];
      for (const { name, value, maximize } of updates) {
        updated.push(
          ...(await Progression.updateValue({ name }, String(value), maximize)),
        );
      }
      return updated;
    });
  }
}
