/** Paste listeners. */

import * as vscode from "vscode";
import { ProgressionController } from "../database/controller/progressions";
import { constants } from "../constants";
import logger from "../utils/logger";
import { config } from "../config/config";
import { shouldIgnoreUri } from "./files";

export namespace shortcutsListeners {
  /** Time the user has to pick an option of "Paste As...". */
  const PASTE_AS_TIMEOUT_MS = 60000;

  /** A "Paste As..." whose options were listed and none picked yet. */
  interface PendingPaste {
    uri: string;
    text: string;
    cursors: number;
    expires: number;
  }
  let pendingPasteAs: PendingPaste | undefined;

  /**
   * Counts a paste, and a multi-cursor paste above one cursor.
   *
   * @param cursors - Number of cursors the text is pasted on
   *
   * @see _proofs/Proofs/Listeners/Shortcuts/Pastes.lean
   */
  function countPaste(cursors: number): void {
    ProgressionController.increaseProgression(
      constants.criteria.NUMBER_OF_PASTES,
    ).catch((err: unknown) => logger.error(err));
    if (cursors > 1) {
      ProgressionController.increaseProgression(
        constants.criteria.MULTI_CURSOR_PASTES,
      ).catch((err: unknown) => logger.error(err));
    }
  }

  /** Removes the line ending and indentation differences of a text. */
  function normalize(text: string): string {
    return text
      .split(/\r\n?|\n/)
      .map((line) => line.trim())
      .join("\n")
      .trim();
  }

  /**
   * Whether text inserted at one cursor is the clipboard text, or one of its lines
   * when they are spread over as many cursors.
   */
  function isPastedText(inserted: string, clipboard: string): boolean {
    const text = normalize(inserted);
    return (
      text === normalize(clipboard) ||
      (text !== "" &&
        clipboard.split(/\r\n?|\n/).some((line) => normalize(line) === text))
    );
  }

  /** Paste edit provider counting pastes. It never provides an edit. */
  export class AchievementsPasteEditProvider
    implements vscode.DocumentPasteEditProvider
  {
    provideDocumentPasteEdits(
      document: vscode.TextDocument,
      ranges: readonly vscode.Range[],
      dataTransfer: vscode.DataTransfer,
      context: vscode.DocumentPasteEditContext,
      _token: vscode.CancellationToken,
    ): vscode.ProviderResult<vscode.DocumentPasteEdit[]> {
      // undefined: VS Code performs the default paste
      if (shouldIgnoreUri(document.uri)) {
        return undefined;
      }
      if (context.triggerKind === vscode.DocumentPasteTriggerKind.PasteAs) {
        // Options listed, not pasted yet: see handleTextDocumentChange
        const item = dataTransfer.get("text/plain");
        if (!item) {
          return undefined;
        }
        return item.asString().then((text) => {
          pendingPasteAs = {
            uri: document.uri.toString(),
            text,
            cursors: ranges.length,
            expires: Date.now() + PASTE_AS_TIMEOUT_MS,
          };
          return undefined;
        });
      }
      countPaste(ranges.length);
      return undefined;
    }
  }

  /**
   * Counts the pending "Paste As..." when the first change of its document is the
   * pasted text, and drops it otherwise.
   */
  export function handleTextDocumentChange(
    event: vscode.TextDocumentChangeEvent,
  ): void {
    const pending = pendingPasteAs;
    if (
      !pending ||
      event.contentChanges.length === 0 ||
      event.document.uri.toString() !== pending.uri
    ) {
      return;
    }
    pendingPasteAs = undefined;
    if (
      Date.now() <= pending.expires &&
      event.reason === undefined && // not an undo / redo
      event.contentChanges.length === pending.cursors &&
      event.contentChanges.every((change) =>
        isPastedText(change.text, pending.text),
      )
    ) {
      countPaste(pending.cursors);
    }
  }

  /** Registers the listeners. */
  export function activate(context: vscode.ExtensionContext): void {
    if (config.isListenerEnabled(constants.listeners.SHORTCUTS)) {
      logger.info("Starting shortcuts events listeners");

      context.subscriptions.push(
        vscode.languages.registerDocumentPasteEditProvider(
          { scheme: "file" },
          new AchievementsPasteEditProvider(),
          {
            providedPasteEditKinds: [vscode.DocumentDropOrPasteEditKind.Text],
            pasteMimeTypes: ["text/plain"],
          },
        ),
        vscode.workspace.onDidChangeTextDocument(handleTextDocumentChange),
      );

      logger.debug("Shortcuts listeners activated");
    } else {
      logger.info("Shortcuts listeners are disabled");
    }
  }
}
