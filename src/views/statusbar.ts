/** Status bar item and its quick progress menu. */

import * as vscode from "vscode";
import { AchievementController } from "../database/controller/achievements";
import { ProgressionController } from "../database/controller/progressions";
import Achievement from "../database/model/tables/Achievement";
import { constants } from "../constants";
import logger from "../utils/logger";

export const STATUS_BAR_MENU_COMMAND = "achievements.statusBarMenu";

export interface StatusBarData {
  available: boolean;
  unlockedCount: number;
  totalCount: number;
  totalExp: number;
  closest?: { title: string; ratio: number };
  latest?: { title: string; achievedAt: Date | undefined };
}

interface AchievementsMenuItem extends vscode.QuickPickItem {
  action?: "view" | "settings";
}

/** Time after the menu closes during which a click does not reopen it. */
const RECLOSE_WINDOW_MS = 200;

/**
 * Formats a ratio as a text progress bar followed by a percentage.
 *
 * @param ratio - The completion ratio, between 0 and 1
 * @param width - The number of characters in the bar
 */
export function formatProgressBar(ratio: number, width = 10): string {
  const clamped = Math.min(1, Math.max(0, ratio));
  const filled = Math.round(clamped * width);
  const bar = "▰".repeat(filled) + "▱".repeat(width - filled);
  return `${bar} ${Math.round(clamped * 100)}%`;
}

/** Gathers the data of the menu, `available: false` when the database is not. */
export async function gatherStatusBarData(): Promise<StatusBarData> {
  try {
    const [
      { totalAchievements, achievedCount },
      progressions,
      closest,
      latest,
    ] = await Promise.all([
      Achievement.getAchievementStats(),
      ProgressionController.getProgressions(),
      AchievementController.getClosestAchievableAchievement(),
      AchievementController.getLatestAchievedAchievement(),
    ]);

    return {
      available: true,
      unlockedCount: achievedCount,
      totalCount: totalAchievements,
      totalExp: Number(progressions[constants.criteria.EXP]) || 0,
      closest: closest
        ? { title: closest.achievement.title, ratio: closest.ratio }
        : undefined,
      latest: latest
        ? {
            title: latest.title,
            achievedAt: latest.achievedAt
              ? new Date(latest.achievedAt)
              : undefined,
          }
        : undefined,
    };
  } catch (error) {
    logger.error("Failed to gather status bar data: " + String(error));
    return {
      available: false,
      unlockedCount: 0,
      totalCount: 0,
      totalExp: 0,
    };
  }
}

/** Builds the items of the menu: actions, then progress. */
export function buildMenuItems(data: StatusBarData): AchievementsMenuItem[] {
  const items: AchievementsMenuItem[] = [
    { label: "$(star-full) View Achievements", action: "view" },
    { label: "$(gear) Settings", action: "settings" },
    { label: "Progress", kind: vscode.QuickPickItemKind.Separator },
  ];

  if (!data.available) {
    items.push({
      label: "$(warning) Achievement tracking is disabled or unavailable",
    });
    return items;
  }

  items.push(
    {
      label: `$(check-all) ${data.unlockedCount}/${data.totalCount} achievements unlocked  ${formatProgressBar(
        data.totalCount === 0 ? 1 : data.unlockedCount / data.totalCount,
      )}`,
    },
    {
      label: `$(zap) ${data.totalExp} XP`,
    },
    {
      label: "Unlocking soon",
      kind: vscode.QuickPickItemKind.Separator,
    },
    {
      label: data.closest
        ? `$(target) ${data.closest.title}  ${formatProgressBar(data.closest.ratio)}`
        : "$(target) No achievement currently in progress",
    },
    {
      label: "Latest Achievement",
      kind: vscode.QuickPickItemKind.Separator,
    },
    {
      label: data.latest
        ? `$(sparkle) ${data.latest.title}${
            data.latest.achievedAt
              ? ` — ${data.latest.achievedAt.toLocaleDateString()}`
              : ""
          }`
        : "$(sparkle) No achievements unlocked yet",
    },
  );

  return items;
}

/** Registers the status bar item and its command. */
export function registerAchievementsStatusBar(
  context: vscode.ExtensionContext,
): void {
  let quickPick: vscode.QuickPick<AchievementsMenuItem> | undefined;
  let lastHideTime = 0;

  const toggleCommand = vscode.commands.registerCommand(
    STATUS_BAR_MENU_COMMAND,
    async () => {
      if (quickPick) {
        quickPick.hide();
        return;
      }
      if (Date.now() - lastHideTime < RECLOSE_WINDOW_MS) {
        return;
      }

      const data = await gatherStatusBarData();
      const qp = vscode.window.createQuickPick<AchievementsMenuItem>();
      qp.items = buildMenuItems(data);
      qp.placeholder = "Achievements";

      qp.onDidAccept(() => {
        const [selected] = qp.selectedItems;
        qp.hide();
        if (selected?.action === "view") {
          vscode.commands.executeCommand("achievements.show");
        } else if (selected?.action === "settings") {
          vscode.commands.executeCommand("achievements.settings");
        }
      });
      qp.onDidHide(() => {
        lastHideTime = Date.now();
        quickPick = undefined;
        qp.dispose();
      });

      quickPick = qp;
      qp.show();
    },
  );
  context.subscriptions.push(toggleCommand);

  const statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  );
  statusBarItem.text = "$(star-full)";
  statusBarItem.tooltip = "Achievements";
  statusBarItem.command = STATUS_BAR_MENU_COMMAND;
  statusBarItem.show();
  context.subscriptions.push(statusBarItem);
}
