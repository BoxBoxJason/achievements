/**
 * Achievement awarder processing module
 *
 * @module awarder
 * @author BoxBoxJason
 */

import * as vscode from "vscode";
import { config } from "../config/config";
import logger from "../utils/logger";
import Progression from "../database/model/tables/Progression";
import { constants } from "../constants";
import * as celebration from "../views/celebration";

/**
 * Award an achievement to the user, logs and announces it with the mascot
 * card or a notification, depending on the settings
 *
 * @param {Object} achievement - The achievement to award
 * @returns {Promise<void>}
 */
export async function awardAchievement(achievement: {
  id: number;
  title: string;
  exp: number;
  achievedAt: string;
}): Promise<void> {
  const message = `Achievement unlocked: ${achievement.title} (${achievement.exp} exp)`;
  if (config.notificationsEnabled()) {
    const notify = () => showNotification(message);
    if (
      config.getCelebrationStyle() !== "mascot" ||
      !celebration.celebrate(achievement, notify)
    ) {
      notify();
    }
  }
  await Progression.addValue({ name: constants.criteria.EXP }, achievement.exp);
  logger.info(message);
}

/**
 * Shows the unlock notification with a shortcut to the achievements panel
 *
 * @param {string} message - The unlock message
 */
function showNotification(message: string): void {
  void vscode.window
    .showInformationMessage(`🏆 ${message}`, "Browse Achievements")
    .then(
      (selection) => {
        if (selection === "Browse Achievements") {
          return vscode.commands.executeCommand("achievements.show");
        }
        return undefined;
      },
      (error: unknown) => {
        logger.error(error);
      },
    );
}
