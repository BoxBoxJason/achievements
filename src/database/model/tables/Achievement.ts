/**
 * Achievement class definition and methods, used for database operations
 *
 * @class Achievement
 * @author BoxBoxJason
 */

import { db_model } from "../model";
import { parseValue } from "../../../utils/types";
import { catalog, CatalogAchievement } from "../catalog";
import {
  compareValues,
  containsLike,
  SqlOrderable,
} from "../../../utils/sqlite";

// ==================== TYPES ====================

// Stacking achievement template, used to create a list of achievements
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
// Achievement dictionary, used to create an achievement
export interface AchievementDict {
  id?: number;
  title: string;
  // Key shared by every tier of a stacking template, defaults to the title
  chain?: string;
  icon: string;
  category: string;
  group: string;
  labels: string[];
  criteria: { [key: string]: unknown };
  description: string;
  tier: number;
  exp: number;
  hidden: boolean;
  requires: number[];
  repeatable: boolean;
  achieved?: boolean;
  achievedAt?: Date;
}
// Achievement select request filters, used to filter achievements
export interface AchievementSelectRequestFilters {
  offset?: number;
  limit?: number;
  category?: string;
  group?: string;
  labels?: string[];
  title?: string;
  criterias?: string[];
  achieved?: boolean;
  hidden?: boolean;
  achievable?: boolean;
  sortCriteria?: string;
  sortDirection?: string;
  count?: boolean;
  // Opaque id echoed back in the response so callers can discard stale,
  // out-of-order responses to superseded requests.
  requestId?: number;
}
// Status filter of a tier chain:
// - unlocked: at least one tier achieved
// - remaining: at least one tier left to achieve
// - completed: every tier achieved
export type AchievementChainStatus = "unlocked" | "remaining" | "completed";
// Achievement chain select request filters, used to filter tier chains.
// The tier-level achieved / achievable filters are replaced by status.
export interface AchievementChainSelectRequestFilters
  extends Omit<AchievementSelectRequestFilters, "achieved" | "achievable"> {
  status?: AchievementChainStatus;
}
// Achievement row, used to represent an achievement row from the database
export interface AchievementRow {
  id: number;
  title: string;
  chain: string | null;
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
  criteria: Array<{
    progression_name: string;
    required_value: unknown;
    type: string;
  }>;
}

// A tier chain: every tier of a stacking template, summarized by the tier
// currently worked on (the lowest one not achieved yet, or the top tier once
// the chain is completed)
export interface AchievementChainRow {
  chain: string;
  tierCount: number;
  achievedCount: number;
  lastAchievedAt: string | null;
  current: AchievementRow;
}
// Sort keys accepted by getAchievementsRawFormat, by sortCriteria
const SORT_KEYS: Record<string, (entry: CatalogAchievement) => SqlOrderable> = {
  achieved: (entry) => (catalog.isAchieved(entry) ? 1 : 0),
  title: (entry) => entry.title,
  category: (entry) => entry.category,
  '"group"': (entry) => entry.group,
  achievedAt: (entry) => catalog.achievedAt(entry),
  tier: (entry) => entry.tier,
  exp: (entry) => entry.exp,
};

// A tier chain being built: its tiers matching the filters and aggregates
interface ChainSummary {
  chain: string;
  tiers: CatalogAchievement[];
  tierCount: number;
  achievedCount: number;
  lastAchievedAt: string | null;
  current: CatalogAchievement;
}

// Sort keys accepted by getAchievementChainsRawFormat: the chain aggregates,
// or the current tier
const CHAIN_SORT_KEYS: Record<string, (chain: ChainSummary) => SqlOrderable> = {
  achieved: (chain) => chain.achievedCount / chain.tierCount,
  title: (chain) => chain.current.title,
  category: (chain) => chain.current.category,
  '"group"': (chain) => chain.current.group,
  achievedAt: (chain) => chain.lastAchievedAt,
  tier: (chain) => chain.achievedCount,
  exp: (chain) => chain.current.exp,
};

/**
 * Parses a sort direction, ascending when none is given
 *
 * @param {string | undefined} sortDirection - The requested direction
 * @returns {number} - 1 for ascending, -1 for descending
 */
function parseSortDirection(sortDirection: string | undefined): number {
  if (!sortDirection) {
    return 1;
  }
  const direction = sortDirection.toUpperCase();
  if (direction !== "ASC" && direction !== "DESC") {
    throw new Error(`Invalid sort direction: ${sortDirection}`);
  }
  return direction === "ASC" ? 1 : -1;
}

/**
 * The row of an achievement, with its unlock state
 *
 * @param {CatalogAchievement} entry - The achievement
 * @returns {AchievementRow} - Its row
 */
function toAchievementRow(entry: CatalogAchievement): AchievementRow {
  return {
    id: entry.id,
    title: entry.title,
    chain: entry.chain,
    icon: entry.icon,
    category: entry.category,
    group: entry.group,
    labels: [...entry.labels],
    description: entry.description,
    tier: entry.tier,
    exp: entry.exp,
    hidden: entry.hidden,
    achieved: catalog.isAchieved(entry),
    achievedAt: catalog.achievedAt(entry),
    repeatable: entry.repeatable,
    requirements: [...entry.requirements],
    criteria: entry.criteria.map((criterion) => ({
      progression_name: criterion.progression,
      required_value: String(criterion.required),
      type: criterion.type,
    })),
  };
}

/**
 * Whether an achievement matches the filters every tier of a chain shares
 * (they come from its template)
 *
 * @param {CatalogAchievement} entry - The achievement
 * @param {AchievementChainSelectRequestFilters} filters - The filters
 * @returns {boolean} - Whether it matches
 */
function matchesTemplateFilters(
  entry: CatalogAchievement,
  filters: AchievementChainSelectRequestFilters,
): boolean {
  if (filters.category && entry.category !== filters.category) {
    return false;
  }
  if (filters.group && entry.group !== filters.group) {
    return false;
  }
  if (
    filters.labels &&
    filters.labels.length > 0 &&
    !filters.labels.every((label) => entry.labels.includes(label))
  ) {
    return false;
  }
  if (
    filters.criterias &&
    filters.criterias.length > 0 &&
    !entry.criteria.some((criterion) =>
      filters.criterias?.includes(criterion.progression),
    )
  ) {
    return false;
  }
  if (filters.hidden !== undefined && entry.hidden !== filters.hidden) {
    return false;
  }
  return true;
}

/**
 * Achievement class, contains the information of an achievement and its processing methods
 *
 * @class Achievement
 *
 * @property {number} id - The unique identifier of the achievement
 * @property {string} title - The title of the achievement
 * @property {string} chain - The key shared by every tier of the achievement
 * @property {string} icon - The path to the icon of the achievement
 * @property {string} category - The category of the achievement
 * @property {string} group - The group of the achievement
 * @property {string[]} labels - The labels of the achievement
 * @property {Criteria} criteria - The criteria of the achievement
 * @property {string} description - The description of the achievement
 * @property {number} tier - The tier of the achievement
 * @property {number} exp - The exp of the achievement
 * @property {boolean} hidden - The hidden status of the achievement
 * @property {number[]} requires - The list of required achievements to unlock this achievement
 * @property {boolean} repeatable - The repeatable status of the achievement
 * @property {boolean} achieved - The achieved status of the achievement
 * @property {Date} achievedAt - The date at which the achievement was achieved
 *
 * @method fromRow - Creates an achievement from a row
 * @method updateAchieved - Updates the achieved status of the achievement
 * @method updateAchievedFromId - Updates the achieved status of an achievement by ID
 * @method getAchievements - Retrieves achievements based on a list of criterias
 */
class Achievement {
  // ==================== PROPERTIES ====================
  public id?: number;
  public title: string;
  public chain: string;
  public icon: string;
  public category: string;
  public group: string;
  public labels: string[];
  public criteria: { [key: string]: unknown };
  public description: string;
  public tier: number;
  public exp: number;
  public hidden: boolean;
  public requires: number[];
  public repeatable: boolean;
  public achieved = false;
  public achievedAt: Date | undefined;

  /**
   * Creates an instance of Achievement.
   *
   * @param {AchievementDict} data - The data to create the achievement from
   * @memberof Achievement
   * @constructor
   * @throws {Error} - If the data is invalid
   * @returns {Achievement} - The created achievement
   */
  constructor(data: AchievementDict) {
    // Destructuring data object for validation and assignment
    const {
      id,
      title: rawTitle,
      chain: rawChain,
      icon: rawIcon,
      category: rawCategory,
      group: rawGroup,
      labels,
      criteria,
      description: rawDescription,
      tier,
      exp,
      hidden,
      requires,
      repeatable,
    } = data;

    let title = rawTitle;
    let icon = rawIcon;
    let category = rawCategory;
    let group = rawGroup;
    let description = rawDescription;

    // Input validation
    title = title.trim();
    if (!title) {
      throw new Error("title must not be empty");
    }
    icon = icon.trim();
    if (!icon) {
      throw new Error("icon must not be empty");
    }
    category = category.trim();
    if (!category) {
      throw new Error("category must not be empty");
    }
    group = group.trim();
    if (!group) {
      throw new Error("group must not be empty");
    }
    if (!criteria) {
      throw new Error("criteria must not be empty");
    }
    description = description.trim();
    if (!description) {
      throw new Error("description must not be empty");
    }
    if (tier < 0) {
      throw new Error("tier must be a positive integer");
    }
    if (exp < 0) {
      throw new Error("exp must be a positive integer");
    }
    for (const requirement of requires) {
      if (requirement < 0) {
        throw new Error("requirement must be an existing achievement id");
      }
    }
    for (const label of labels) {
      if (!label) {
        throw new Error("label must not be empty");
      }
    }

    // Assigning properties
    this.title = title;
    this.chain = rawChain?.trim() || title;
    this.icon = icon;
    this.category = category;
    this.group = group;
    this.labels = labels;
    this.criteria = criteria;
    this.description = description;
    this.tier = tier;
    this.exp = exp;
    this.hidden = hidden;
    this.requires = requires;
    this.repeatable = repeatable;
    if (id) {
      this.id = id;
      this.achieved = data.achieved || false;
      this.achievedAt = data.achievedAt;
    }
  }

  // ==================== FROM methods ====================

  /**
   * Creates an achievement from a row
   *
   * @static
   * @memberof Achievement
   * @method fromRow
   *
   * @param {AchievementRow} row - The row to create the achievement from
   * @returns {Achievement} - The created achievement
   */
  static fromRow(row: AchievementRow): Achievement {
    return new Achievement({
      id: row.id,
      title: row.title,
      chain: row.chain ?? undefined,
      icon: row.icon,
      category: row.category,
      group: row.group,
      labels: row.labels,
      criteria: row.criteria.reduce((acc: Record<string, unknown>, c) => {
        acc[c.progression_name] = parseValue(c.required_value, c.type);
        return acc;
      }, {}),
      description: row.description,
      tier: row.tier,
      exp: row.exp,
      hidden: Boolean(row.hidden),
      requires: row.requirements, // Directly use the array of IDs
      repeatable: Boolean(row.repeatable),
      achieved: Boolean(row.achieved),
      achievedAt: row.achievedAt ? new Date(row.achievedAt) : undefined,
    });
  }

  // ==================== UPDATE ====================

  /**
   * Updates the achieved status of the achievement
   *
   * @memberof Achievement
   * @method updateAchieved
   *
   * @param {boolean} achieved - The achieved status of the achievement
   * @returns {Promise<void>}
   */
  async updateAchieved(achieved = true): Promise<void> {
    this.achieved = achieved;
    this.achievedAt = achieved ? new Date() : undefined;
    if (this.id === undefined) {
      throw new Error("Cannot update achievement without ID");
    }
    await Achievement.updateAchievedFromId(this.id, achieved);
  }

  /**
   * Updates the achieved status of an achievement by ID
   *
   * @static
   * @memberof Achievement
   * @method updateAchievedFromId
   *
   * @param {number} id - The ID of the achievement to update
   * @param {boolean} achieved - The achieved status of the achievement
   * @returns {Promise<void>}
   */
  static async updateAchievedFromId(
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

  // ==================== GET ====================

  /**
   * Retrieves achievements based off (optional) filters
   *
   * @static
   * @memberof Achievement
   * @method getAchievementsRawFormat
   *
   * @param {AchievementSelectRequestFilters} filters - The filters to apply
   * @returns {Promise<{ count: number | null; achievements: AchievementRow[] }>} - The list of achievements
   *
   * @see _proofs/Proofs/Database/Achievement/Pagination.lean
   */
  static async getAchievementsRawFormat(
    filters: AchievementSelectRequestFilters,
  ): Promise<{
    count: number | null;
    achievements: AchievementRow[];
  }> {
    await db_model.getDB();
    const titleMatches = filters.title ? containsLike(filters.title) : null;
    const isUnlocked = (id: number) => {
      const requirement = catalog.getById(id);
      return requirement !== undefined && catalog.isAchieved(requirement);
    };

    let entries = catalog.all().filter((entry) => {
      if (!matchesTemplateFilters(entry, filters)) {
        return false;
      }
      if (titleMatches && !titleMatches(entry.title)) {
        return false;
      }
      if (
        filters.achieved !== undefined &&
        catalog.isAchieved(entry) !== filters.achieved
      ) {
        return false;
      }
      if (filters.achievable === true) {
        // Every requirement is unlocked
        return entry.requirements.every(isUnlocked);
      }
      if (filters.achievable === false) {
        // At least one requirement is unlocked
        return entry.requirements.some(isUnlocked);
      }
      return true;
    });

    const count = filters.count ? entries.length : null;

    if (filters.sortCriteria) {
      const key = SORT_KEYS[filters.sortCriteria];
      if (!key) {
        throw new Error(`Invalid sort criteria: ${filters.sortCriteria}`);
      }
      const direction = parseSortDirection(filters.sortDirection);
      entries = [...entries].sort(
        (a, b) => direction * compareValues(key(a), key(b)) || a.id - b.id,
      );
    }

    const start = filters.offset || 0;
    const end =
      filters.limit === undefined ? undefined : start + filters.limit;
    return {
      count,
      achievements: entries.slice(start, end).map(toAchievementRow),
    };
  }

  /**
   * Retrieves achievements based on a list of criterias
   *
   * @static
   * @memberof Achievement
   * @method getAchievements
   *
   * @param {AchievementSelectRequestFilters} filters - The filters to apply
   * @returns {Promise<{ count: number | null; achievements: Achievement[] }>} - The list of achievements
   */
  static async getAchievements(
    filters: AchievementSelectRequestFilters,
  ): Promise<{
    count: number | null;
    achievements: Achievement[];
  }> {
    const { count, achievements } =
      await Achievement.getAchievementsRawFormat(filters);
    return {
      count,
      achievements: achievements.map(Achievement.fromRow),
    };
  }

  /**
   * Retrieves tier chains based off (optional) filters. Every tier of a
   * stacking template shares a chain, so a chain is paginated, counted and
   * sorted as a single entry.
   *
   * @static
   * @memberof Achievement
   * @method getAchievementChainsRawFormat
   *
   * @param {AchievementChainSelectRequestFilters} filters - The filters to apply
   * @returns {Promise<{ count: number | null; chains: AchievementChainRow[] }>} - The list of chains
   *
   * @see _proofs/Proofs/Database/Achievement/Chains.lean
   */
  static async getAchievementChainsRawFormat(
    filters: AchievementChainSelectRequestFilters,
  ): Promise<{
    count: number | null;
    chains: AchievementChainRow[];
  }> {
    await db_model.getDB();
    if (
      filters.status !== undefined &&
      !["unlocked", "remaining", "completed"].includes(filters.status)
    ) {
      throw new Error(`Invalid status: ${String(filters.status)}`);
    }

    // Tier-level filters keep or drop whole chains (every tier shares them)
    const tiersByChain = new Map<string, CatalogAchievement[]>();
    for (const entry of catalog.all()) {
      if (matchesTemplateFilters(entry, filters)) {
        const tiers = tiersByChain.get(entry.chain) ?? [];
        tiers.push(entry);
        tiersByChain.set(entry.chain, tiers);
      }
    }

    const titleMatches = filters.title ? containsLike(filters.title) : null;
    let chains: ChainSummary[] = [];
    for (const [chain, tiers] of tiersByChain) {
      const achievedCount = tiers.filter(catalog.isAchieved).length;
      // Chain-level filters, applied on the aggregates
      if (titleMatches && !tiers.some((tier) => titleMatches(tier.title))) {
        continue;
      }
      if (
        (filters.status === "unlocked" && achievedCount === 0) ||
        (filters.status === "remaining" && achievedCount === tiers.length) ||
        (filters.status === "completed" && achievedCount !== tiers.length)
      ) {
        continue;
      }

      let lastAchievedAt: string | null = null;
      for (const tier of tiers) {
        const at = catalog.achievedAt(tier);
        if (at !== null && (lastAchievedAt === null || at > lastAchievedAt)) {
          lastAchievedAt = at;
        }
      }
      // The current tier is the lowest tier not achieved yet, or the top
      // tier once every tier is achieved
      const pending = tiers.filter((tier) => !catalog.isAchieved(tier));
      const byTier = (a: CatalogAchievement, b: CatalogAchievement) =>
        a.tier - b.tier || a.id - b.id;
      const current =
        pending.length > 0
          ? [...pending].sort(byTier)[0]
          : [...tiers].sort(byTier)[tiers.length - 1];

      chains.push({
        chain,
        tiers,
        tierCount: tiers.length,
        achievedCount,
        lastAchievedAt,
        current,
      });
    }

    const count = filters.count ? chains.length : null;

    let sortKey: ((chain: ChainSummary) => SqlOrderable) | undefined;
    let direction = 1;
    if (filters.sortCriteria) {
      sortKey = CHAIN_SORT_KEYS[filters.sortCriteria];
      if (!sortKey) {
        throw new Error(`Invalid sort criteria: ${filters.sortCriteria}`);
      }
      direction = parseSortDirection(filters.sortDirection);
    }
    // The chain key breaks ties, keeping the pagination stable
    chains = chains.sort(
      (a, b) =>
        (sortKey ? direction * compareValues(sortKey(a), sortKey(b)) : 0) ||
        compareValues(a.chain, b.chain),
    );

    // A negative limit means no limit
    const start = filters.offset ?? 0;
    const limit = filters.limit ?? -1;
    const page = chains.slice(start, limit < 0 ? undefined : start + limit);

    return {
      count,
      chains: page.map((chain) => ({
        chain: chain.chain,
        tierCount: chain.tierCount,
        achievedCount: chain.achievedCount,
        lastAchievedAt: chain.lastAchievedAt,
        current: toAchievementRow(chain.current),
      })),
    };
  }

  /**
   * Retrieves every tier of a chain, lowest tier first
   *
   * @static
   * @memberof Achievement
   * @method getChainTiersRawFormat
   *
   * @param {string} chain - The chain key
   * @param {boolean} [hidden] - Only return hidden (true) or visible (false) tiers, like the chains filter
   * @returns {Promise<AchievementRow[]>} - The tiers of the chain
   */
  static async getChainTiersRawFormat(
    chain: string,
    hidden?: boolean,
  ): Promise<AchievementRow[]> {
    await db_model.getDB();
    return catalog
      .getChain(chain)
      .filter((tier) => hidden === undefined || tier.hidden === hidden)
      .map(toAchievementRow);
  }

  /**
   * Retrieves the total number of achievements and the total number of achieved achievements.
   *
   * @static
   * @memberof Achievement
   * @method getAchievementStats
   *
   * @returns {Promise<{ totalAchievements: number, achievedCount: number }>} - The total achievements and achieved achievements.
   */
  static async getAchievementStats(): Promise<{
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

  /**
   * Distinct values, sorted the way ORDER BY sorts them
   *
   * @param {string[]} values - The values
   * @returns {string[]} - The distinct values, sorted
   */
  private static distinctSorted(values: string[]): string[] {
    return [...new Set(values)].sort(compareValues);
  }

  /**
   * Retrieves the available groups
   *
   * @static
   * @memberof Achievement
   * @method getGroups
   *
   * @returns {Promise<string[]>} - The list of groups
   */
  static async getGroups(): Promise<string[]> {
    await db_model.getDB();
    return Achievement.distinctSorted(catalog.all().map((entry) => entry.group));
  }

  /**
   * Retrieves the available categories
   *
   * @static
   * @memberof Achievement
   * @method getCategories
   *
   * @returns {Promise<string[]>} - The list of categories
   */
  static async getCategories(): Promise<string[]> {
    await db_model.getDB();
    return Achievement.distinctSorted(
      catalog.all().map((entry) => entry.category),
    );
  }

  /**
   * Retrieves the available labels
   *
   * @static
   * @memberof Achievement
   * @method getLabels
   *
   * @returns {Promise<string[]>} - The list of labels
   */
  static async getLabels(): Promise<string[]> {
    await db_model.getDB();
    return Achievement.distinctSorted(
      catalog.all().flatMap((entry) => entry.labels),
    );
  }
}

export default Achievement;
