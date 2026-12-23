/** Database content created and cleaned on startup. */

import Progression from "../tables/Progression";
import { catalog } from "../catalog";
import { constants } from "../../../constants";
import logger from "../../../utils/logger";
import { db_model } from "../model";

export namespace db_init {
  /**
   * Progressions no listener tracks, deleted on every startup with their
   * achievements.
   */
  export const OBSOLETE_PROGRESSIONS: readonly string[] = [
    "codeSnippetsCount",
    "forcedPushesCount",
  ];

  /** Deletes the obsolete progressions and every achievement based on them. */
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

    db_model.transaction(db, () => {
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
    });
    db_model.scheduleSave();
  }

  /**
   * Creates the missing default progressions and corrects the type of the others.
   *
   * @returns The number of progressions written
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

  /** Lists the default progressions. */
  function buildDefaultProgressions(): Progression[] {
    const textual: string[] = [
      constants.criteria.LAST_STREAK_DATE,
      constants.criteria.LAST_NIGHT_OWL_DATE,
      constants.criteria.LAST_EARLY_BIRD_DATE,
    ];
    return Object.values(constants.criteria)
      .flatMap((name) =>
        name.includes("%s")
          ? constants.labels.LANGUAGES.map((language) =>
              name.replace("%s", language),
            )
          : [name],
      )
      .map((name) =>
        textual.includes(name)
          ? new Progression({ name, type: "string", value: "" })
          : new Progression({ name, type: "integer", value: 0 }),
      );
  }

  /**
   * Deletes the catalog rows other versions store in the database. The unlocked
   * achievements are kept.
   *
   * @returns Whether anything was deleted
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
    db_model.transaction(db, () => {
      db.run("DELETE FROM achievement_labels");
      db.run("DELETE FROM achievement_requirements");
      db.run("DELETE FROM achievement_criterias");
      db.run("DELETE FROM achievements WHERE achieved = 0");
    });
    db.run("VACUUM");
    db_model.scheduleSave();
    return true;
  }

  /**
   * Cleans and completes the database, then loads the progressions and unlocked
   * achievements in memory.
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
