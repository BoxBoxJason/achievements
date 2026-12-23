/** Queries and unlocks on the achievement catalog. */

import { db_model } from "../model";
import { catalog, CatalogAchievement } from "../catalog";
import {
  compareValues,
  containsLike,
  SqlOrderable,
} from "../../../utils/sqlite";

/** A list of achievements of increasing difficulty: one per tier. */
export interface StackingAchievementTemplate {
  title: string;
  icon: string;
  category: string;
  group: string;
  labels: string[];
  criterias: string[];
  criteriasFunctions: ((tier: number) => number)[];
  description: string;
  minTier: number;
  maxTier: number;
  expFunction: (tier: number) => number;
  hidden: boolean;
  requires: number[];
}

/** Filters shared by the achievement and the tier chain queries. */
interface CommonFilters {
  offset?: number;
  limit?: number;
  category?: string;
  group?: string;
  labels?: string[];
  title?: string;
  criterias?: string[];
  hidden?: boolean;
  sortCriteria?: string;
  sortDirection?: string;
  /** Whether to count every match, whatever the page. */
  count?: boolean;
}

export interface AchievementSelectRequestFilters extends CommonFilters {
  achieved?: boolean;
  /** Only keep the achievements whose requirements are all unlocked. */
  achievable?: boolean;
}

const CHAIN_STATUSES = ["unlocked", "remaining", "completed"] as const;

/**
 * Status of a tier chain: at least one tier achieved (unlocked), at least one
 * left (remaining), or every tier achieved (completed).
 */
export type AchievementChainStatus = (typeof CHAIN_STATUSES)[number];

export interface AchievementChainSelectRequestFilters extends CommonFilters {
  status?: AchievementChainStatus;
  /** Echoed back in the response, to tell outdated responses apart. */
  requestId?: number;
}

/** An achievement with its unlock state, JSON serializable. */
export interface AchievementRow {
  id: number;
  title: string;
  chain: string;
  icon: string;
  category: string;
  group: string;
  labels: string[];
  description: string;
  tier: number;
  exp: number;
  hidden: boolean;
  achieved: boolean;
  achievedAt: string | null;
  repeatable: boolean;
  requirements: number[];
  criteria: { progression: string; required: number }[];
}

/** Aggregates of a tier chain. */
interface ChainSummary<Tier> {
  chain: string;
  tierCount: number;
  achievedCount: number;
  lastAchievedAt: string | null;
  /** The lowest tier not achieved yet, or the top one. */
  current: Tier;
}

export type AchievementChainRow = ChainSummary<AchievementRow>;

type SortKeys<T> = Record<string, (item: T) => SqlOrderable>;

const SORT_KEYS: SortKeys<CatalogAchievement> = {
  achieved: (entry) => (catalog.isAchieved(entry) ? 1 : 0),
  title: (entry) => entry.title,
  category: (entry) => entry.category,
  '"group"': (entry) => entry.group,
  achievedAt: (entry) => catalog.achievedAt(entry),
  tier: (entry) => entry.tier,
  exp: (entry) => entry.exp,
};

const CHAIN_SORT_KEYS: SortKeys<ChainSummary<CatalogAchievement>> = {
  achieved: (chain) => chain.achievedCount / chain.tierCount,
  title: (chain) => chain.current.title,
  category: (chain) => chain.current.category,
  '"group"': (chain) => chain.current.group,
  achievedAt: (chain) => chain.lastAchievedAt,
  tier: (chain) => chain.achievedCount,
  exp: (chain) => chain.current.exp,
};

/**
 * Builds the comparison a query sorts with.
 *
 * @param keys - The accepted sort criteria
 * @param filters - The query filters, ascending when no direction is given
 * @returns The comparison, leaving the order alone without sort criteria
 * @throws When the sort criteria or direction is invalid
 */
function sorter<T>(
  keys: SortKeys<T>,
  { sortCriteria, sortDirection = "ASC" }: CommonFilters,
): (a: T, b: T) => number {
  if (sortCriteria === undefined) {
    return () => 0;
  }
  if (!Object.hasOwn(keys, sortCriteria)) {
    throw new Error(`Invalid sort criteria: ${sortCriteria}`);
  }
  const directions: Record<string, number> = { ASC: 1, DESC: -1 };
  const direction = directions[sortDirection.toUpperCase()];
  if (!direction) {
    throw new Error(`Invalid sort direction: ${sortDirection}`);
  }
  const key = keys[sortCriteria];
  return (a, b) => direction * compareValues(key(a), key(b));
}

function paginate<T>(items: T[], { offset = 0, limit }: CommonFilters): T[] {
  return items.slice(offset, limit === undefined ? undefined : offset + limit);
}

function toAchievementRow(entry: CatalogAchievement): AchievementRow {
  return {
    ...entry,
    achieved: catalog.isAchieved(entry),
    achievedAt: catalog.achievedAt(entry),
  };
}

/** Whether an achievement matches the filters every tier of a chain shares. */
function matchesTemplateFilters(
  entry: CatalogAchievement,
  { category, group, labels, criterias, hidden }: CommonFilters,
): boolean {
  return (
    (!category || entry.category === category) &&
    (!group || entry.group === group) &&
    (!labels || labels.every((label) => entry.labels.includes(label))) &&
    (!criterias?.length ||
      entry.criteria.some(({ progression }) =>
        criterias.includes(progression),
      )) &&
    (hidden === undefined || entry.hidden === hidden)
  );
}

function matchesStatus(
  status: AchievementChainStatus | undefined,
  achievedCount: number,
  tierCount: number,
): boolean {
  switch (status) {
    case "unlocked":
      return achievedCount > 0;
    case "remaining":
      return achievedCount < tierCount;
    case "completed":
      return achievedCount === tierCount;
    default:
      return true;
  }
}

function summarize(
  chain: string,
  tiers: CatalogAchievement[],
): ChainSummary<CatalogAchievement> {
  const pending = tiers.filter((tier) => !catalog.isAchieved(tier));
  const unlockDates = tiers.flatMap((tier) => catalog.achievedAt(tier) ?? []);
  return {
    chain,
    tierCount: tiers.length,
    achievedCount: tiers.length - pending.length,
    lastAchievedAt: unlockDates.sort().at(-1) ?? null,
    current: pending[0] ?? tiers[tiers.length - 1],
  };
}

namespace Achievement {
  /**
   * Unlocks or locks an achievement. An unknown id is ignored.
   *
   * @param id - The achievement id
   * @param achieved - Whether to unlock it
   */
  export async function updateAchievedFromId(
    id: number,
    achieved = true,
  ): Promise<void> {
    const db = await db_model.getDB();
    const entry = catalog.getById(id);
    if (!entry) {
      return;
    }
    if (achieved) {
      catalog.unlock(db, entry, new Date().toISOString());
    } else {
      catalog.lock(db, entry);
    }
  }

  /**
   * Selects achievements.
   *
   * @param filters - The filters, sort and page
   * @returns The page, and the number of matches when asked for
   * @throws When the sort is invalid
   *
   * @see _proofs/Proofs/Database/Achievement/Pagination.lean
   */
  export async function getAchievementsRawFormat(
    filters: AchievementSelectRequestFilters,
  ): Promise<{ count: number | null; achievements: AchievementRow[] }> {
    await db_model.getDB();
    const titleMatches = containsLike(filters.title ?? "");
    const isUnlocked = (id: number) => {
      const requirement = catalog.getById(id);
      return requirement !== undefined && catalog.isAchieved(requirement);
    };
    const compare = sorter(SORT_KEYS, filters);
    const entries = catalog
      .all()
      .filter(
        (entry) =>
          matchesTemplateFilters(entry, filters) &&
          titleMatches(entry.title) &&
          (filters.achieved === undefined ||
            catalog.isAchieved(entry) === filters.achieved) &&
          (!filters.achievable || entry.requirements.every(isUnlocked)),
      )
      .sort((a, b) => compare(a, b) || a.id - b.id);
    return {
      count: filters.count ? entries.length : null,
      achievements: paginate(entries, filters).map(toAchievementRow),
    };
  }

  /**
   * Selects tier chains. The title filter keeps a chain when any of its tiers
   * matches, the others apply to the whole chain.
   *
   * @param filters - The filters, sort and page
   * @returns The page, and the number of matches when asked for
   * @throws When the status or the sort is invalid
   *
   * @see _proofs/Proofs/Database/Achievement/Chains.lean
   */
  export async function getAchievementChainsRawFormat(
    filters: AchievementChainSelectRequestFilters,
  ): Promise<{ count: number | null; chains: AchievementChainRow[] }> {
    await db_model.getDB();
    const { status } = filters;
    if (status !== undefined && !CHAIN_STATUSES.includes(status)) {
      throw new Error(`Invalid status: ${String(status)}`);
    }
    const titleMatches = containsLike(filters.title ?? "");
    const compare = sorter(CHAIN_SORT_KEYS, filters);
    const chains = catalog
      .chains()
      .map(([chain, tiers]): [string, CatalogAchievement[]] => [
        chain,
        tiers.filter((tier) => matchesTemplateFilters(tier, filters)),
      ])
      .filter(([, tiers]) => tiers.some((tier) => titleMatches(tier.title)))
      .map(([chain, tiers]) => summarize(chain, tiers))
      .filter((chain) =>
        matchesStatus(status, chain.achievedCount, chain.tierCount),
      )
      .sort((a, b) => compare(a, b) || compareValues(a.chain, b.chain));
    return {
      count: filters.count ? chains.length : null,
      chains: paginate(chains, filters).map((chain) => ({
        ...chain,
        current: toAchievementRow(chain.current),
      })),
    };
  }

  /**
   * Lists the tiers of a chain, lowest first.
   *
   * @param chain - The chain key
   * @param hidden - Only keep the hidden, or the visible, tiers
   * @returns The tiers, none when the chain does not exist
   */
  export async function getChainTiersRawFormat(
    chain: string,
    hidden?: boolean,
  ): Promise<AchievementRow[]> {
    await db_model.getDB();
    return catalog
      .getChain(chain)
      .filter((tier) => hidden === undefined || tier.hidden === hidden)
      .map(toAchievementRow);
  }

  /** Counts the achievements, and the unlocked ones. */
  export async function getAchievementStats(): Promise<{
    totalAchievements: number;
    achievedCount: number;
  }> {
    await db_model.getDB();
    const entries = catalog.all();
    return {
      totalAchievements: entries.length,
      achievedCount: entries.filter(catalog.isAchieved).length,
    };
  }

  /** Lists the values the achievements can be filtered by, sorted. */
  export async function getFilterValues(): Promise<{
    categories: string[];
    groups: string[];
    labels: string[];
  }> {
    await db_model.getDB();
    const distinct = (select: (entry: CatalogAchievement) => string[]) =>
      [...new Set(catalog.all().flatMap(select))].sort(compareValues);
    return {
      categories: distinct((entry) => [entry.category]),
      groups: distinct((entry) => [entry.group]),
      labels: distinct((entry) => entry.labels),
    };
  }
}

export default Achievement;
