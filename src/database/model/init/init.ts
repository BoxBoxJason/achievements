/**
 * Database init module
 *
 * @namespace db_init
 * @description This module initializes the database with default achievements and progressions
 * @see Achievement
 * @see StackingTemplates
 * @see Progression
 * @see constants
 * @see logger
 * @author BoxBoxJason
 */

import * as crypto from "node:crypto";
import Achievement, { StackingAchievementTemplate } from "../tables/Achievement";
import { StackingTemplates } from "./StackingTemplates";
import Progression from "../tables/Progression";
import { constants } from "../../../constants";
import logger from "../../../utils/logger";
import { db_model } from "../model";
import { SEED_FINGERPRINT_KEY } from "../migrations";

/**
 * Database init module functions
 *
 * @namespace db_init
 *
 * @function activate - Initializes the database with default achievements and progressions, unless already up to date
 * @function seedFingerprint - Fingerprint of the default achievements and progressions
 * @function removeObsoleteAchievements - Deletes the achievements that cannot be tracked anymore
 * @function collectStackingTemplates - Lists the default stacking templates
 * @function createAchievementsFromStackingTemplates - Creates achievements from the stacking templates
 * @function buildDefaultProgressions - Lists the default progressions
 * @function createIntegerProgressions - Creates integer progressions
 */
export namespace db_init {
  /**
   * Progressions no listener can track anymore. They are deleted on every
   * startup along with the achievements based on them: a database shared
   * with an older version of the extension (devcontainers) gets them back
   * each time that version starts.
   *
   * @memberof db_init
   */
  export const OBSOLETE_PROGRESSIONS: readonly string[] = [
    // "Snippets Master": no stable VS Code API reports snippet insertions
    "codeSnippetsCount",
    // Never used: the git extension API does not report forced pushes
    "forcedPushesCount",
  ];

  /**
   * Deletes the obsolete progressions and every achievement based on them.
   * Foreign keys are not enforced, so dependent rows are deleted explicitly.
   *
   * @memberof db_init
   *
   * @returns {Promise<void>}
   */
  export async function removeObsoleteAchievements(): Promise<void> {
    const names = [...OBSOLETE_PROGRESSIONS];
    if (names.length === 0) {
      return;
    }
    const db = await db_model.getDB();
    const namePlaceholders = names.map(() => "?").join(", ");

    const progressions = db.exec(
      `SELECT id FROM progressions WHERE name IN (${namePlaceholders})`,
      names,
    );
    if (progressions.length === 0) {
      return; // Nothing to remove, the usual case
    }
    logger.info(`Removing obsolete progressions: ${names.join(", ")}`);

    db.run("BEGIN TRANSACTION");
    try {
      const result = db.exec(
        `SELECT DISTINCT c.achievement_id FROM achievement_criterias c
         JOIN progressions p ON p.id = c.progression_id
         WHERE p.name IN (${namePlaceholders})`,
        names,
      );
      const achievementIds = (result[0]?.values ?? []).map((row) =>
        Number(row[0]),
      );

      if (achievementIds.length > 0) {
        const idPlaceholders = achievementIds.map(() => "?").join(", ");
        db.run(
          `DELETE FROM achievement_labels WHERE achievement_id IN (${idPlaceholders})`,
          achievementIds,
        );
        db.run(
          `DELETE FROM achievement_requirements
           WHERE achievement_id IN (${idPlaceholders})
              OR requirement_id IN (${idPlaceholders})`,
          [...achievementIds, ...achievementIds],
        );
        db.run(
          `DELETE FROM achievement_criterias WHERE achievement_id IN (${idPlaceholders})`,
          achievementIds,
        );
        db.run(
          `DELETE FROM achievements WHERE id IN (${idPlaceholders})`,
          achievementIds,
        );
      }

      db.run(
        `DELETE FROM achievement_criterias WHERE progression_id IN (
           SELECT id FROM progressions WHERE name IN (${namePlaceholders})
         )`,
        names,
      );
      db.run(
        `DELETE FROM progressions WHERE name IN (${namePlaceholders})`,
        names,
      );
      db.run("COMMIT");
      db_model.scheduleSave();
    } catch (error) {
      db.run("ROLLBACK");
      throw error;
    }
  }

  /**
   * Lists every default stacking template along with the multiplier its
   * criteria values are stored with (time spent templates count hours, but
   * their progressions count seconds)
   *
   * @memberof db_init
   *
   * @returns {[StackingAchievementTemplate, number][]} - The templates and their multipliers
   */
  function collectStackingTemplates(): [StackingAchievementTemplate, number][] {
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
   * Creates default achievements from the stacking templates
   *
   * @memberof db_init
   *
   * @returns {Promise<void>}
   */
  async function createAchievementsFromStackingTemplates(): Promise<void> {
    logger.debug("Creating achievements from stacking templates");
    for (const [template, multiplier] of collectStackingTemplates()) {
      await Achievement.fromStackingTemplateToDB(template, multiplier);
    }
  }

  /**
   * Creates default integer progressions in the database
   *
   * @memberof db_init
   *
   * @returns {Promise<void>}
   */
  async function createIntegerProgressions(): Promise<void> {
    logger.debug("Creating integer progressions");
    await Progression.toDB(buildDefaultProgressions());
  }

  /**
   * Lists the default progressions
   *
   * @memberof db_init
   *
   * @returns {Progression[]} - The default progressions
   */
  function buildDefaultProgressions(): Progression[] {
    const progressions: Progression[] = [];

    for (const criteria of Object.values(constants.criteria)) {
      if (
        criteria !== constants.criteria.LINES_OF_CODE_LANGUAGE &&
        criteria !== constants.criteria.FILES_CREATED_LANGUAGE &&
        criteria !== constants.criteria.LAST_STREAK_DATE &&
        criteria !== constants.criteria.LAST_NIGHT_OWL_DATE &&
        criteria !== constants.criteria.LAST_EARLY_BIRD_DATE
      ) {
        const progression = new Progression({
          name: criteria,
          type: "integer",
          value: 0,
        });
        progressions.push(progression);
      } else if (
        criteria === constants.criteria.LAST_STREAK_DATE ||
        criteria === constants.criteria.LAST_NIGHT_OWL_DATE ||
        criteria === constants.criteria.LAST_EARLY_BIRD_DATE
      ) {
        const progression = new Progression({
          name: criteria,
          type: "string",
          value: "",
        });
        progressions.push(progression);
      } else if (criteria === constants.criteria.LINES_OF_CODE_LANGUAGE) {
        for (const language of Object.values(constants.labels.LANGUAGES)) {
          const progression = new Progression({
            name: criteria.replace("%s", language),
            type: "integer",
            value: 0,
          });
          progressions.push(progression);
        }
      } else if (criteria === constants.criteria.FILES_CREATED_LANGUAGE) {
        for (const language of Object.values(constants.labels.LANGUAGES)) {
          const progression = new Progression({
            name: criteria.replace("%s", language),
            type: "integer",
            value: 0,
          });
          progressions.push(progression);
        }
      }
    }
    return progressions;
  }

  /**
   * Version of the seeding itself. Bump it when the way the catalog is
   * written changes (Achievement.fromStackingTemplateToDB, Progression.toDB,
   * removeObsoleteAchievements...) without the templates changing.
   *
   * @memberof db_init
   */
  export const SEED_VERSION = 1;

  /**
   * Fingerprint of everything the seeding writes: the default progressions,
   * every tier of every template (criteria functions and exp evaluated), the
   * obsolete progressions and the seeding version. Any change seeds again.
   *
   * @memberof db_init
   *
   * @returns {string} - The fingerprint
   */
  export function seedFingerprint(): string {
    const hash = crypto.createHash("sha256");
    const add = (value: unknown) => hash.update(JSON.stringify(value) + "\n");
    add(SEED_VERSION);
    add(OBSOLETE_PROGRESSIONS);
    for (const { name, type, value } of buildDefaultProgressions()) {
      add([name, type, value]);
    }
    for (const [template, multiplier] of collectStackingTemplates()) {
      // Functions do not serialize: evaluate them on every tier instead
      const tiers: unknown[] = [];
      for (let tier = template.minTier; tier <= template.maxTier; tier++) {
        tiers.push([
          template.criteriasFunctions.map((func) => func(tier)),
          template.expFunction(tier),
        ]);
      }
      add([template, multiplier, tiers]);
    }
    return hash.digest("hex");
  }

  /**
   * Initializes the database with default achievements and progressions.
   *
   * Seeding takes ~100ms (thousands of upserts), and almost always writes
   * exactly what is already there: it is skipped when the catalog was
   * seeded with the same fingerprint. Any other write to the catalog, by
   * this version or by an older one sharing the database, makes database
   * triggers forget the fingerprint (see migration 3).
   *
   * @memberof db_init
   *
   * @returns {Promise<boolean>} - Whether the catalog was seeded
   */
  export async function activate(): Promise<boolean> {
    const db = await db_model.getDB();
    const fingerprint = seedFingerprint();
    const stored = db_model.get<{ value: string }>(
      db,
      "SELECT value FROM meta WHERE key = ?",
      [SEED_FINGERPRINT_KEY],
    );
    if (stored?.value === fingerprint) {
      logger.debug("Default achievements and progressions are up to date");
      return false;
    }

    logger.info(
      "Populating database with default achievements and progressions"
    );
    await removeObsoleteAchievements();
    await createIntegerProgressions();
    await createAchievementsFromStackingTemplates();
    await Achievement.assignMissingChains();
    // Written last: the seeding above fired the triggers that forget it
    db.run(
      `INSERT INTO meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [SEED_FINGERPRINT_KEY, fingerprint],
    );
    db_model.scheduleSave();
    logger.info("Database populated successfully");
    return true;
  }
}
