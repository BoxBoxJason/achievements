/**
 * Database init module
 *
 * @namespace db_init
 * @description This module initializes the database with the default progressions
 * @see catalog
 * @see Progression
 * @see constants
 * @see logger
 * @author BoxBoxJason
 */

import Progression from "../tables/Progression";
import { catalog } from "../catalog";
import { constants } from "../../../constants";
import logger from "../../../utils/logger";
import { db_model } from "../model";

/**
 * Database init module functions
 *
 * @namespace db_init
 *
 * @function activate - Initializes the database with the default progressions and drops the stored catalog
 * @function removeObsoleteAchievements - Deletes the achievements that cannot be tracked anymore
 * @function buildDefaultProgressions - Lists the default progressions
 * @function syncDefaultProgressions - Creates the missing default progressions
 * @function compactCatalog - Deletes the catalog rows an older version stored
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
   * Creates the default progressions missing from the database, and gives
   * the existing ones their default type. Only the differing rows are
   * written: on most startups, none.
   *
   * @memberof db_init
   *
   * @returns {Promise<number>} - The number of progressions written
   */
  export async function syncDefaultProgressions(): Promise<number> {
    const db = await db_model.getDB();
    const stored = new Map(
      db_model
        .getAll<{ name: string; type: string }>(
          db,
          'SELECT name, "type" FROM progressions',
        )
        .map(({ name, type }) => [name, type]),
    );
    const outdated = buildDefaultProgressions().filter(
      (progression) => stored.get(progression.name) !== progression.type,
    );
    if (outdated.length > 0) {
      logger.debug(`Writing ${outdated.length} default progressions`);
      await Progression.toDB(outdated);
    }
    return outdated.length;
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
   * Deletes the achievement catalog rows left in the database: the catalog
   * is built in memory from the templates (see catalog), the database only
   * keeps the unlocked achievements.
   *
   * An older version of the extension sharing the database (devcontainers)
   * writes the whole catalog back on each of its startups. It upserts on
   * title, so the unlocked rows kept here keep their unlock state for it,
   * and this runs again on the next startup of this version. Unlocked rows
   * of achievements no template defines anymore are kept, unused.
   *
   * @memberof db_init
   *
   * @returns {Promise<boolean>} - Whether anything was deleted
   */
  export async function compactCatalog(): Promise<boolean> {
    const db = await db_model.getDB();
    const leftovers = db.exec(
      `SELECT EXISTS (SELECT 1 FROM achievement_criterias)
        OR EXISTS (SELECT 1 FROM achievement_labels)
        OR EXISTS (SELECT 1 FROM achievement_requirements)
        OR EXISTS (SELECT 1 FROM achievements WHERE achieved = 0)`,
    )[0].values[0][0];
    if (!leftovers) {
      return false;
    }

    logger.info("Removing the stored achievement catalog, it is built in memory");
    db.run("BEGIN TRANSACTION");
    try {
      db.run("DELETE FROM achievement_labels");
      db.run("DELETE FROM achievement_requirements");
      db.run("DELETE FROM achievement_criterias");
      db.run("DELETE FROM achievements WHERE achieved = 0");
      db.run("COMMIT");
    } catch (error) {
      db.run("ROLLBACK");
      throw error;
    }
    // Give the freed pages back: the file is rewritten whole on every save
    db.run("VACUUM");
    db_model.scheduleSave();
    return true;
  }

  /**
   * Initializes the database: removes the obsolete progressions, creates
   * the missing default ones, and drops the stored achievement catalog.
   * Then (re)loads the progressions and unlocked achievements in memory.
   *
   * @memberof db_init
   *
   * @returns {Promise<void>}
   */
  export async function activate(): Promise<void> {
    const db = await db_model.getDB();
    // The steps below write progressions with SQL
    Progression.flush(db);
    await removeObsoleteAchievements();
    await syncDefaultProgressions();
    await compactCatalog();
    Progression.load(db);
    catalog.load(db);
  }
}
