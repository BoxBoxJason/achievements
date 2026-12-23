/** Achievement requests of the webview and the status bar. */

import Achievement, {
  AchievementChainRow,
  AchievementChainSelectRequestFilters,
  AchievementRow,
  AchievementSelectRequestFilters,
} from "../model/tables/Achievement";
import { ProgressionController, ProgressionDict } from "./progressions";

export namespace AchievementController {
  /**
   * Selects achievements, with the default filters applied.
   *
   * @throws When a filter is invalid
   */
  export async function getAchievements(
    filters: AchievementSelectRequestFilters,
  ): Promise<{ count: number | null; achievements: AchievementRow[] }> {
    return Achievement.getAchievementsRawFormat(withDefaults(filters));
  }

  /**
   * Selects tier chains, with the default filters applied.
   *
   * @returns The chains, with the completion ratio of their current tier, null
   * once completed
   * @throws When a filter is invalid
   */
  export async function getJsonAchievementChains(
    filters: AchievementChainSelectRequestFilters,
  ): Promise<{
    count: number | null;
    chains: (AchievementChainRow & { progress: number | null })[];
  }> {
    const { count, chains } = await Achievement.getAchievementChainsRawFormat(
      withDefaults(filters),
    );
    const progressions = await ProgressionController.getProgressions();
    return {
      count,
      chains: chains.map((chain) => ({
        ...chain,
        progress: chain.current.achieved
          ? null
          : computeCompletionRatio(chain.current.criteria, progressions),
      })),
    };
  }

  /**
   * Computes how close criteria are to being met: the ratio of the least
   * complete one.
   *
   * @param criteria - The required progression values
   * @param progressions - The current progression values
   * @returns A ratio between 0 and 1, 0 without criteria
   */
  export function computeCompletionRatio(
    criteria: AchievementRow["criteria"],
    progressions: ProgressionDict,
  ): number {
    if (criteria.length === 0) {
      return 0;
    }
    return Math.min(
      ...criteria.map(({ progression, required }) => {
        const value = progressions[progression];
        const current = typeof value === "number" ? value : 0;
        return required <= 0
          ? 1
          : Math.min(1, Math.max(0, current / required));
      }),
    );
  }

  /**
   * Finds the visible, achievable achievement closest to completion, picked at
   * random among equals.
   */
  export async function getClosestAchievableAchievement(): Promise<
    { achievement: AchievementRow; ratio: number } | undefined
  > {
    const { achievements } = await getAchievements({
      achieved: false,
      hidden: false,
      achievable: true,
      limit: 1000,
    });
    if (achievements.length === 0) {
      return undefined;
    }
    const progressions = await ProgressionController.getProgressions();
    const candidates = achievements.map((achievement) => ({
      achievement,
      ratio: computeCompletionRatio(achievement.criteria, progressions),
    }));
    const best = Math.max(...candidates.map(({ ratio }) => ratio));
    const closest = candidates.filter(({ ratio }) => ratio === best);
    return closest[Math.floor(Math.random() * closest.length)];
  }

  /** Finds the visible achievement unlocked last. */
  export async function getLatestAchievedAchievement(): Promise<
    AchievementRow | undefined
  > {
    const { achievements } = await getAchievements({
      achieved: true,
      hidden: false,
      sortCriteria: "achievedAt",
      sortDirection: "DESC",
      limit: 1,
    });
    return achievements[0];
  }

  function trimAll(values: string[] | undefined): string[] | undefined {
    const trimmed = values?.map((value) => value.trim()).filter(Boolean);
    return trimmed?.length ? trimmed : undefined;
  }

  /**
   * Trims the filters, drops the blank ones and applies the defaults.
   *
   * @throws When the limit or the offset is negative
   */
  function withDefaults<T extends AchievementChainSelectRequestFilters>(
    filters: T,
  ): T {
    const { limit = 50, offset = 0 } = filters;
    if (limit < 0) {
      throw new Error("Limit cannot be negative");
    }
    if (offset < 0) {
      throw new Error("Offset cannot be negative");
    }
    return {
      ...filters,
      limit,
      offset,
      hidden: filters.hidden ?? false,
      sortCriteria: (filters.sortCriteria ?? "achieved").trim(),
      sortDirection: (filters.sortDirection ?? "DESC").trim(),
      title: filters.title?.trim() || undefined,
      category: filters.category?.trim() || undefined,
      group: filters.group?.trim() || undefined,
      criterias: trimAll(filters.criterias),
      labels: trimAll(filters.labels),
    };
  }
}
