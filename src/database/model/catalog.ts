/**
 * In-memory achievement catalog and unlock state.
 *
 * The achievements are fully defined by the stacking templates, so they are
 * built in memory (in well under a millisecond) instead of being stored in,
 * and queried from, the database. The database only keeps what the user did:
 * the progressions, the daily sessions, and one `achievements` row per
 * unlocked achievement (keyed by title).
 *
 * @namespace catalog
 * @author BoxBoxJason
 */

import { Database } from "sql.js";
import { db_model } from "./model";
import { StackingTemplates } from "./init/StackingTemplates";
import type { StackingAchievementTemplate } from "./tables/Achievement";
import logger from "../../utils/logger";

// ==================== TYPES ====================

// A criterion of a catalog achievement: the progression must reach required
export interface CatalogCriterion {
  progression: string;
  required: number;
  type: string;
}

// A tier of a stacking template
export interface CatalogAchievement {
  // Position in the catalog, stable for a given set of templates
  id: number;
  title: string;
  // Key shared by every tier of a template: its title template
  chain: string;
  icon: string;
  category: string;
  group: string;
  labels: string[];
  description: string;
  tier: number;
  exp: number;
  hidden: boolean;
  repeatable: boolean;
  // Ids of the achievements to unlock first (the previous tier)
  requirements: number[];
  criteria: CatalogCriterion[];
}

// ==================== MODULE VARIABLES ====================

let entries: CatalogAchievement[] | null = null;
let byId = new Map<number, CatalogAchievement>();
let byTitle = new Map<string, CatalogAchievement>();
let byChain = new Map<string, CatalogAchievement[]>();
let byProgression = new Map<string, CatalogAchievement[]>();
// Templates added by tests on top of the default ones
let extraTemplates: [StackingAchievementTemplate, number][] = [];
// Unlocked achievements: title -> achievedAt (ISO-8601, null if unknown)
let achieved = new Map<string, string | null>();

const UNLOCK_QUERY = `INSERT INTO achievements
    (title, chain, icon, category, "group", description, tier, exp, hidden, repeatable, achieved, achievedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(title) DO UPDATE SET achieved = 1, achievedAt = excluded.achievedAt`;

// ==================== MODULE FUNCTIONS ====================

/**
 * In-memory achievement catalog namespace
 *
 * @namespace catalog
 */
export namespace catalog {
  /**
   * Lists every default stacking template along with the multiplier its
   * criteria values are stored with (time spent templates count hours, but
   * their progressions count seconds)
   *
   * @memberof catalog
   *
   * @returns {[StackingAchievementTemplate, number][]} - The templates and their multipliers
   */
  export function collectStackingTemplates(): [
    StackingAchievementTemplate,
    number,
  ][] {
    const templates: [StackingAchievementTemplate, number][] = [];
    const namespaces = [
      StackingTemplates.productivity,
      StackingTemplates.git,
      StackingTemplates.vscode,
      StackingTemplates.files,
    ];
    for (const namespace of namespaces) {
      for (const func of Object.values(namespace)) {
        if (typeof func !== "function") {
          continue;
        }
        const achievements = (
          func as () => StackingAchievementTemplate | StackingAchievementTemplate[]
        )();
        if (Array.isArray(achievements)) {
          for (const achievement of achievements) {
            templates.push([achievement, 1]);
          }
        } else if (
          namespace === StackingTemplates.productivity &&
          achievements.group === "time spent"
        ) {
          templates.push([achievements, 3600]);
        } else {
          templates.push([achievements, 1]);
        }
      }
    }
    return templates;
  }

  /**
   * Adds the tiers of a template to the catalog being built. A title already
   * in the catalog is redefined in place.
   *
   * @param {CatalogAchievement[]} list - The catalog being built
   * @param {Map<string, CatalogAchievement>} titles - Its entries by title
   * @param {StackingAchievementTemplate} template - The template
   * @param {number} multiplier - Multiplier of the criteria values
   *
   * @see _proofs/Proofs/Database/Catalog/Thresholds.lean
   */
  function addTemplate(
    list: CatalogAchievement[],
    titles: Map<string, CatalogAchievement>,
    template: StackingAchievementTemplate,
    multiplier: number,
  ): void {
    let previous: CatalogAchievement | undefined;
    for (let tier = template.minTier; tier <= template.maxTier; tier++) {
      const title = template.title.replace(
        "%d",
        (tier - template.minTier + 1).toString(),
      );
      let description = template.description;
      const criteria = new Map<string, number>();
      template.criterias.forEach((progression, index) => {
        const value = template.criteriasFunctions[index](tier);
        criteria.set(progression, value * multiplier);
        // The description shows the template unit (hours, not seconds)
        description = description.replace(progression, String(value));
      });

      const existing = titles.get(title);
      const entry: CatalogAchievement = {
        id: existing?.id ?? list.length + 1,
        title,
        chain: template.title,
        icon: template.icon,
        category: template.category,
        group: template.group,
        labels: [...new Set(template.labels)],
        description,
        tier,
        exp: template.expFunction(tier),
        hidden: template.hidden,
        repeatable: false,
        requirements: [
          ...new Set([
            ...template.requires,
            ...(previous ? [previous.id] : []),
          ]),
        ].sort((a, b) => a - b),
        criteria: [...criteria].map(([progression, required]) => ({
          progression,
          required,
          type: typeof required,
        })),
      };
      if (existing) {
        list[existing.id - 1] = entry;
      } else {
        list.push(entry);
      }
      titles.set(title, entry);
      previous = entry;
    }
  }

  /**
   * Builds the catalog and its lookup tables, once
   *
   * @returns {CatalogAchievement[]} - Every achievement, by id
   *
   * @see _proofs/Proofs/Database/Catalog/Shipped.lean
   */
  function build(): CatalogAchievement[] {
    if (entries) {
      return entries;
    }
    const list: CatalogAchievement[] = [];
    const titles = new Map<string, CatalogAchievement>();
    for (const [template, multiplier] of [
      ...collectStackingTemplates(),
      ...extraTemplates,
    ]) {
      addTemplate(list, titles, template, multiplier);
    }

    byId = new Map(list.map((entry) => [entry.id, entry]));
    byTitle = titles;
    byChain = new Map();
    byProgression = new Map();
    for (const entry of list) {
      const tiers = byChain.get(entry.chain) ?? [];
      tiers.push(entry);
      byChain.set(entry.chain, tiers);
      for (const { progression } of entry.criteria) {
        const dependents = byProgression.get(progression) ?? [];
        dependents.push(entry);
        byProgression.set(progression, dependents);
      }
    }
    for (const tiers of byChain.values()) {
      tiers.sort((a, b) => a.tier - b.tier);
    }
    // Lowest requirement first, so a check can stop at the first one unmet
    for (const [progression, dependents] of byProgression) {
      const required = (entry: CatalogAchievement) =>
        entry.criteria.find((c) => c.progression === progression)?.required ?? 0;
      dependents.sort((a, b) => required(a) - required(b) || a.id - b.id);
    }
    entries = list;
    return list;
  }

  /**
   * Every achievement of the catalog, by id
   *
   * @memberof catalog
   *
   * @returns {readonly CatalogAchievement[]} - The achievements
   */
  export function all(): readonly CatalogAchievement[] {
    return build();
  }

  /**
   * @memberof catalog
   * @param {number} id - An achievement id
   * @returns {CatalogAchievement | undefined} - The achievement
   */
  export function getById(id: number): CatalogAchievement | undefined {
    build();
    return byId.get(id);
  }

  /**
   * @memberof catalog
   * @param {string} title - An achievement title
   * @returns {CatalogAchievement | undefined} - The achievement
   */
  export function getByTitle(title: string): CatalogAchievement | undefined {
    build();
    return byTitle.get(title);
  }

  /**
   * @memberof catalog
   * @param {string} chain - A chain key
   * @returns {readonly CatalogAchievement[]} - Its tiers, lowest first
   */
  export function getChain(chain: string): readonly CatalogAchievement[] {
    build();
    return byChain.get(chain) ?? [];
  }

  /**
   * @memberof catalog
   * @param {string} progression - A progression name
   * @returns {readonly CatalogAchievement[]} - The achievements with a criterion on it, lowest requirement first
   */
  export function getDependents(
    progression: string,
  ): readonly CatalogAchievement[] {
    build();
    return byProgression.get(progression) ?? [];
  }

  // ==================== UNLOCK STATE ====================

  /**
   * Load the unlocked achievements from the database
   *
   * @memberof catalog
   *
   * @param {Database} db - The database
   */
  export function load(db: Database): void {
    achieved = new Map();
    try {
      const rows = db_model.getAll<{ title: string; achievedAt: string | null }>(
        db,
        "SELECT title, achievedAt FROM achievements WHERE achieved = 1",
      );
      for (const { title, achievedAt } of rows) {
        achieved.set(title, achievedAt ?? null);
      }
    } catch (err) {
      // A read-only window can open a database without any table yet
      logger.warn(`Could not load unlocked achievements: ${(err as Error).message}`);
    }
  }

  /**
   * @memberof catalog
   * @param {CatalogAchievement} entry - An achievement
   * @returns {boolean} - Whether it is unlocked
   */
  export function isAchieved(entry: CatalogAchievement): boolean {
    return achieved.has(entry.title);
  }

  /**
   * @memberof catalog
   * @param {CatalogAchievement} entry - An achievement
   * @returns {string | null} - When it was unlocked, null if it is not (or unknown)
   */
  export function achievedAt(entry: CatalogAchievement): string | null {
    return achieved.get(entry.title) ?? null;
  }

  /**
   * Mark an achievement as unlocked, in memory and in the database
   *
   * @memberof catalog
   *
   * @param {Database} db - The database
   * @param {CatalogAchievement} entry - The achievement
   * @param {string} at - When it was unlocked (ISO-8601)
   */
  export function unlock(
    db: Database,
    entry: CatalogAchievement,
    at: string,
  ): void {
    const statement = db.prepare(UNLOCK_QUERY);
    try {
      statement.run([
        entry.title,
        entry.chain,
        entry.icon,
        entry.category,
        entry.group,
        entry.description,
        entry.tier,
        entry.exp,
        entry.hidden ? 1 : 0,
        entry.repeatable ? 1 : 0,
        at,
      ]);
    } finally {
      statement.free();
    }
    achieved.set(entry.title, at);
    db_model.scheduleSave();
  }

  /**
   * Mark an achievement as locked again, in memory and in the database
   *
   * @memberof catalog
   *
   * @param {Database} db - The database
   * @param {CatalogAchievement} entry - The achievement
   */
  export function lock(db: Database, entry: CatalogAchievement): void {
    db.run("DELETE FROM achievements WHERE title = ?", [entry.title]);
    achieved.delete(entry.title);
    db_model.scheduleSave();
  }

  // ==================== TESTING ====================

  /**
   * Add a template to the catalog. Used for testing.
   * @internal
   *
   * @param {StackingAchievementTemplate} template - The template
   * @param {number} multiplier - Multiplier of the criteria values
   */
  export function _addTemplate(
    template: StackingAchievementTemplate,
    multiplier = 1,
  ): void {
    extraTemplates.push([template, multiplier]);
    entries = null;
  }

  /**
   * Forget the unlock state, the templates added by tests and the built
   * catalog. Used for testing.
   * @internal
   */
  export function _resetState(): void {
    extraTemplates = [];
    achieved = new Map();
    entries = null;
  }
}
