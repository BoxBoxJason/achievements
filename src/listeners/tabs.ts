/** Tab, editor, terminal and workspace folder listeners. */

import * as vscode from "vscode";
import { ProgressionController } from "../database/controller/progressions";
import { constants } from "../constants";
import logger from "../utils/logger";
import { config } from "../config/config";

let hasMultiCursorSelection = false;

export namespace tabListeners {
  /** Registers the listeners. */
  export function activate(context: vscode.ExtensionContext): void {
    if (config.isListenerEnabled(constants.listeners.TABS)) {
      logger.info("Starting tabs events listeners");

      vscode.window.tabGroups.onDidChangeTabs(
        handleTabsChangedEvent,
        null,
        context.subscriptions,
      );

      vscode.window.onDidChangeTextEditorSelection(
        handleSelectionChangedEvent,
        null,
        context.subscriptions,
      );

      vscode.window.onDidOpenTerminal(
        handleTerminalOpenedEvent,
        null,
        context.subscriptions,
      );

      vscode.workspace.onDidChangeWorkspaceFolders(
        handleWorkspaceFoldersChangedEvent,
        null,
        context.subscriptions,
      );
      handleWorkspaceFoldersChangedEvent().catch((err: unknown) =>
        logger.error(err),
      );

      logger.debug("Tabs listeners activated");
    } else {
      logger.info("Tabs listeners are disabled");
    }
  }

  /** Updates the numbers of simultaneously opened tabs and editor groups. */
  export async function handleTabsChangedEvent(): Promise<void> {
    const tabGroups = vscode.window.tabGroups.all;
    const tabCount = tabGroups.reduce(
      (count, group) => count + group.tabs.length,
      0,
    );
    await ProgressionController.updateProgression(
      constants.criteria.NUMBER_OF_SIMULTANEOUS_TABS,
      tabCount,
    );
    await ProgressionController.updateProgression(
      constants.criteria.NUMBER_OF_SIMULTANEOUS_EDITOR_GROUPS,
      tabGroups.length,
    );
  }

  /**
   * Counts a multi-cursor session when the selection goes from one cursor to
   * several.
   */
  export async function handleSelectionChangedEvent(
    event: vscode.TextEditorSelectionChangeEvent,
  ): Promise<void> {
    if (event.selections.length > 1) {
      if (!hasMultiCursorSelection) {
        hasMultiCursorSelection = true;
        await ProgressionController.increaseProgression(
          constants.criteria.MULTI_CURSOR_SESSIONS,
        );
      }
    } else {
      hasMultiCursorSelection = false;
    }
  }

  /** Counts an opened terminal. */
  export async function handleTerminalOpenedEvent(): Promise<void> {
    await ProgressionController.increaseProgression(
      constants.criteria.TERMINALS_OPENED,
    );
  }

  /** Updates the number of simultaneously opened workspace folders. */
  export async function handleWorkspaceFoldersChangedEvent(): Promise<void> {
    await ProgressionController.updateProgression(
      constants.criteria.NUMBER_OF_SIMULTANEOUS_WORKSPACE_FOLDERS,
      vscode.workspace.workspaceFolders?.length ?? 0,
    );
  }
}
