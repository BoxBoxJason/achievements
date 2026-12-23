/**
 * In-memory achievement catalog, built from the stacking templates, and unlock
 * state, stored as one `achievements` row per unlocked title.
 */

import { Database } from "sql.js";
import { db_model } from "./model";
import { StackingTemplates } from "./init/StackingTemplates";
import type { StackingAchievementTemplate } from "./tables/Achievement";
import logger from "../../utils/logger";

/** A progression and the value it must reach. */
export interface CatalogCriterion {
  progression: string;
  required: number;
}

/** A tier of a stacking template. */
export interface CatalogAchievement {
  /** Position in the catalog. */
  id: number;
  title: string;
  /** Key shared by every tier of a template: its title template. */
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
  /** Ids of the achievements to unlock first. */
  requirements: number[];
  criteria: CatalogCriterion[];
}

let entries: CatalogAchievement[] | null = null;
let byId = new Map<number, CatalogAchievement>();
let byChain = new Map<string, CatalogAchievement[]>();
let byProgression = new Map<string, CatalogAchievement[]>();
/** Templates added by tests. */
let extraTemplates: [StackingAchievementTemplate, number][] = [];
/** Unlock dates (ISO-8601, null if unknown) by title. */
let achieved = new Map<string, string | null>();

const UNLOCK_QUERY = `INSERT INTO achievements
    (title, chain, icon, category, "group", description, tier, exp, hidden, repeatable, achieved, achievedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(title) DO UPDATE SET achieved = 1, achievedAt = excluded.achievedAt`;

/** Achievement catalog. */
export namespace catalog {
  /**
   * Lists the templates with the multiplier of their criteria values: 3600 for the
   * time spent templates, whose values are hours.
   */
  export function collectStackingTemplates(): [
    StackingAchievementTemplate,
    number,
  ][] {
    const { productivity, git, vscode, files } = StackingTemplates;
    return [...productivity, ...git, ...vscode, ...files].map((template) => [
      template,
      template.group === "time spent" ? 3600 : 1,
    ]);
  }

  /**
   * Adds the tiers of a template to a catalog. A title already in it is redefined
   * in place.
   *
   * @param list - The catalog being built
   * @param titles - Its entries by title
   * @param template - The template
   * @param multiplier - Multiplier of the criteria values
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
   * Returns every achievement by id, building the catalog on the first call.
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
    for (const [progression, dependents] of byProgression) {
      const required = (entry: CatalogAchievement) =>
        entry.criteria.find((c) => c.progression === progression)?.required ?? 0;
      dependents.sort((a, b) => required(a) - required(b) || a.id - b.id);
    }
    entries = list;
    return list;
  }

  /** Returns every achievement, by id. */
  export function all(): readonly CatalogAchievement[] {
    return build();
  }

  /** Returns the achievement of an id. */
  export function getById(id: number): CatalogAchievement | undefined {
    build();
    return byId.get(id);
  }

  /** Lists the tier chains by key, lowest tier first. */
  export function chains(): [string, readonly CatalogAchievement[]][] {
    build();
    return [...byChain];
  }

  /** Returns the tiers of a chain, lowest first. */
  export function getChain(chain: string): readonly CatalogAchievement[] {
    build();
    return byChain.get(chain) ?? [];
  }

  /**
   * Returns the achievements with a criterion on a progression, lowest requirement
   * first.
   */
  export function getDependents(
    progression: string,
  ): readonly CatalogAchievement[] {
    build();
    return byProgression.get(progression) ?? [];
  }

  /** Loads the unlocked achievements from the database. */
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
      // No table yet
      logger.warn(`Could not load unlocked achievements: ${(err as Error).message}`);
    }
  }

  /** Whether an achievement is unlocked. */
  export function isAchieved(entry: CatalogAchievement): boolean {
    return achieved.has(entry.title);
  }

  /** Returns when an achievement was unlocked, null if it is not or unknown. */
  export function achievedAt(entry: CatalogAchievement): string | null {
    return achieved.get(entry.title) ?? null;
  }

  /**
   * Unlocks an achievement, in memory and in the database.
   *
   * @param db - The database
   * @param entry - The achievement
   * @param at - The unlock date (ISO-8601)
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

  /** Locks an achievement again, in memory and in the database. */
  export function lock(db: Database, entry: CatalogAchievement): void {
    db.run("DELETE FROM achievements WHERE title = ?", [entry.title]);
    achieved.delete(entry.title);
    db_model.scheduleSave();
  }

  /**
   * Adds a template to the catalog.
   *
   * @internal
   */
  export function _addTemplate(
    template: StackingAchievementTemplate,
    multiplier = 1,
  ): void {
    extraTemplates.push([template, multiplier]);
    entries = null;
  }

  /**
   * Resets the module state.
   *
   * @internal
   */
  export function _resetState(): void {
    extraTemplates = [];
    achieved = new Map();
    entries = null;
  }
}
