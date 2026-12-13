/**
 * Achievements extension for Visual Studio Code main file
 *
 * @author BoxBoxJason
 */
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

/**
 * Show UI warning and status bar when running in read-only mode.
 * Exported so tests can call it directly.
 */
export function showReadOnlyUI(context: vscode.ExtensionContext): void {
  const message =
    "Achievements: Running in read-only mode because another VS Code instance is using the database. Achievements won't be tracked.";

  // Show a persistent warning with an action to open settings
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

  // Add a status bar item to make the state visible at all times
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
    // createStatusBarItem might not be available in some test environments
    // ignore errors to avoid crashing activation
    logger.error("Could not create status bar item for readonly UI: " + err);
  }
}

// This method is called when your extension is activated
// Your extension is activated the very first time the command is executed
/** @see _proofs/Proofs/Activation.lean */
export async function activate(context: vscode.ExtensionContext) {
  // ==================== CONFIG ====================
  config.activate(context);
  const configuration = config.getConfig();
  celebration.activate(context);

  // ==================== COMMANDS ====================
  // Registered before any asynchronous work: a command registered later would
  // be missing entirely ("command 'achievements.show' not found") if anything
  // below it threw, so nothing that can fail may run first.
  registerCommands(context);

  // ==================== DATABASE ====================
  // hasWriteAccess will be false if another instance has the lock
  let hasWriteAccess = false;
  if (configuration.enabled) {
    try {
      hasWriteAccess = await db_model.activate(context);
    } catch (err) {
      // The database is unusable, but the commands stay registered so the
      // user can still reach the settings and see what went wrong.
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

  // ==================== LISTENERS ====================
  // Only activate listeners if we have write access (not in readonly mode)
  // and we're not in test mode
  if (context.extensionMode !== vscode.ExtensionMode.Test && hasWriteAccess) {
    await activateListeners(context);
  } else if (configuration.enabled && !hasWriteAccess) {
    // If we don't have write access, show a UI warning and keep listeners disabled
    showReadOnlyUI(context);
  }
}

/**
 * Register every command contributed in package.json, plus the status bar
 * entry. Synchronous and free of failure paths on purpose: see activate().
 *
 * Warning, do not forget to add each command to the package.json file AND to
 * the subscriptions array
 */
function registerCommands(context: vscode.ExtensionContext): void {
  // Enable command
  const enableCommand = vscode.commands.registerCommand(
    "achievements.enable",
    () => {
      config.enableExtension();
    },
  );
  context.subscriptions.push(enableCommand);

  // Settings command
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

  // Show achievements command, creates a webview panel
  let currentPanel: vscode.WebviewPanel | undefined = undefined;
  const showAchievementsCommand = vscode.commands.registerCommand(
    "achievements.show",
    () => {
      const columnToShowIn = vscode.window.activeTextEditor
        ? vscode.window.activeTextEditor.viewColumn
        : undefined;
      if (currentPanel) {
        // If we already have a panel, show it in the target column
        currentPanel.reveal(columnToShowIn);
      } else {
        // Otherwise, create a new panel
        currentPanel = AchievementsWebview.setupAchievementsPanel(context);

        // Reset when the current panel is closed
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

  // Status bar quick menu
  // Skipped in test mode: the test suite registers it directly against a
  // mock context, which would collide with this real registration.
  if (context.extensionMode !== vscode.ExtensionMode.Test) {
    registerAchievementsStatusBar(context);
  }
}

/**
 * Activate every event listener. Each one is isolated: a listener that throws
 * (a VS Code API it relies on being unavailable, for instance) is reported and
 * skipped instead of taking the remaining listeners down with it.
 */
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

// This method is called when your extension is deactivated
export async function deactivate() {
  await timeListeners.deactivate();
  await db_model.deactivate();
}
