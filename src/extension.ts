/** Extension entry point. */
import * as vscode from "vscode";
import { db_model } from "./database/model/model";
import { ProgressionController } from "./database/controller/progressions";
import { config } from "./config/config";
import { AchievementsWebview } from "./views/management";
import { registerAchievementsStatusBar } from "./views/statusbar";
import * as celebration from "./views/celebration";
import { fileListeners, watchIgnoreSettings } from "./listeners/files";
import { gitListeners } from "./listeners/git";
import { timeListeners } from "./listeners/time";
import { tabListeners } from "./listeners/tabs";
import { taskListeners } from "./listeners/tasks";
import { extensionsListeners } from "./listeners/extensions";
import { debugListeners } from "./listeners/debug";
import { shortcutsListeners } from "./listeners/shortcuts";
import logger from "./utils/logger";

/** Shows the read-only warning and status bar item. */
export function showReadOnlyUI(context: vscode.ExtensionContext): void {
  const message =
    "Achievements: Running in read-only mode because another VS Code instance is using the database. Achievements won't be tracked.";

  void (async () => {
    try {
      const selection = await vscode.window.showWarningMessage(
        message,
        "Open Settings",
      );
      if (selection === "Open Settings") {
        await vscode.commands.executeCommand(
          "workbench.action.openSettings",
          "@ext:boxboxjason.achievements",
        );
      }
    } catch (err) {
      logger.error("Failed to show read-only warning UI: " + String(err));
    }
  })();

  try {
    const statusBarItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100,
    );
    statusBarItem.text = "$(lock) Achievements (read-only)";
    statusBarItem.tooltip = message;
    statusBarItem.show();
    context.subscriptions.push(statusBarItem);
  } catch (err) {
    logger.error("Could not create status bar item for readonly UI: " + err);
  }
}

// Activates the extension.
// 
// @see _proofs/Proofs/Activation.lean
export async function activate(context: vscode.ExtensionContext) {
  config.activate(context);
  const configuration = config.getConfig();
  celebration.activate(context);

  // Must stay before anything that can fail
  registerCommands(context);

  let hasWriteAccess = false;
  if (configuration.enabled) {
    try {
      hasWriteAccess = await db_model.activate(context);
    } catch (err) {
      logger.showError(
        `Achievements: Failed to start the database, achievements will not be tracked: ${
          (err as Error).message
        }`,
      );
      return;
    }
  }

  if (hasWriteAccess) {
    await ProgressionController.unlockCompletedAchievements();
  }

  if (context.extensionMode !== vscode.ExtensionMode.Test && hasWriteAccess) {
    await activateListeners(context);
  } else if (configuration.enabled && !hasWriteAccess) {
    showReadOnlyUI(context);
  }
}

/** Registers the commands of package.json and the status bar item. Must not throw. */
function registerCommands(context: vscode.ExtensionContext): void {
  const enableCommand = vscode.commands.registerCommand(
    "achievements.enable",
    () => {
      config.enableExtension();
    },
  );
  context.subscriptions.push(enableCommand);

  const configurationCommand = vscode.commands.registerCommand(
    "achievements.settings",
    () => {
      vscode.commands.executeCommand(
        "workbench.action.openSettings",
        "@ext:boxboxjason.achievements",
      );
    },
  );
  context.subscriptions.push(configurationCommand);

  let currentPanel: vscode.WebviewPanel | undefined = undefined;
  const showAchievementsCommand = vscode.commands.registerCommand(
    "achievements.show",
    () => {
      const columnToShowIn = vscode.window.activeTextEditor
        ? vscode.window.activeTextEditor.viewColumn
        : undefined;
      if (currentPanel) {
        currentPanel.reveal(columnToShowIn);
      } else {
        currentPanel = AchievementsWebview.setupAchievementsPanel(context);

        currentPanel.onDidDispose(
          () => {
            currentPanel = undefined;
          },
          null,
          context.subscriptions,
        );
      }
    },
  );
  context.subscriptions.push(showAchievementsCommand);

  // The tests register it on a mock context
  if (context.extensionMode !== vscode.ExtensionMode.Test) {
    registerAchievementsStatusBar(context);
  }
}

/** Activates every listener. One that throws is reported and skipped. */
async function activateListeners(
  context: vscode.ExtensionContext,
): Promise<void> {
  const listeners: [string, () => void | Promise<void>][] = [
    ["ignore settings", () => watchIgnoreSettings(context)],
    ["files", () => fileListeners.activate(context)],
    ["git", () => gitListeners.activate(context)],
    ["time", () => timeListeners.activate(context)],
    ["tabs", () => tabListeners.activate(context)],
    ["tasks", () => taskListeners.activate(context)],
    ["extensions", () => extensionsListeners.activate(context)],
    ["debug", () => debugListeners.activate(context)],
    ["shortcuts", () => shortcutsListeners.activate(context)],
  ];

  for (const [name, activateListener] of listeners) {
    try {
      await activateListener();
    } catch (err) {
      logger.error(
        `Failed to activate ${name} listeners: ${(err as Error).message}`,
      );
    }
  }
}

/** Deactivates the extension. */
export async function deactivate() {
  await timeListeners.deactivate();
  await db_model.deactivate();
}
