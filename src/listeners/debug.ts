/** Debug session and breakpoint listeners. */

import * as vscode from "vscode";
import { ProgressionController } from "../database/controller/progressions";
import { constants } from "../constants";
import { config } from "../config/config";
import logger from "../utils/logger";

export namespace debugListeners {
  /** Registers the listeners. */
  export function activate(context: vscode.ExtensionContext): void {
    if (config.isListenerEnabled(constants.listeners.DEBUG)) {
      logger.info("Starting debug events listeners");

      vscode.debug.onDidStartDebugSession(
        async (_event: vscode.DebugSession) => {
          await ProgressionController.increaseProgression(
            constants.criteria.DEBUGGER_SESSIONS,
          );
        },
        null,
        context.subscriptions,
      );

      vscode.debug.onDidChangeBreakpoints(
        async (event: vscode.BreakpointsChangeEvent) => {
          if (event.added.length > 0) {
            await ProgressionController.increaseProgression(
              constants.criteria.BREAKPOINTS,
              event.added.length,
            );
          }
        },
        null,
        context.subscriptions,
      );

      logger.debug("Debug listeners activated");
    } else {
      logger.info("Debug events listeners are disabled");
    }
  }
}
