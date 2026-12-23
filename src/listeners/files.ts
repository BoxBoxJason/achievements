/** File, text and diagnostics listeners. */

import * as fs from "node:fs";
import * as vscode from "vscode";
import { ProgressionController } from "../database/controller/progressions";
import { constants } from "../constants";
import path from "node:path";
import logger from "../utils/logger";
import { config } from "../config/config";

let ignoredDirectoryNames = new Set<string>();
let ignoredFileNames = new Set<string>();

function refreshIgnoredMatchers(): void {
  const extensionRawConfig = vscode.workspace.getConfiguration("achievements");

  ignoredDirectoryNames = new Set(
    extensionRawConfig
      .get<string[]>("ignore.directories", [
        ...constants.ignore.DEFAULT_DIRECTORIES,
      ])
      .filter((name) => typeof name === "string")
      .map((name) => name.trim())
      .filter((name) => name.length > 0),
  );

  ignoredFileNames = new Set(
    extensionRawConfig
      .get<string[]>("ignore.files", [...constants.ignore.DEFAULT_FILES])
      .filter((name) => typeof name === "string")
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 0),
  );
}

/**
 * Reloads the ignore lists when their settings change.
 *
 * @see _proofs/Proofs/Listeners/Files/Ignore.lean
 */
export function watchIgnoreSettings(context: vscode.ExtensionContext): void {
  vscode.workspace.onDidChangeConfiguration(
    (event) => {
      if (
        event.affectsConfiguration("achievements.ignore.files") ||
        event.affectsConfiguration("achievements.ignore.directories")
      ) {
        refreshIgnoredMatchers();
      }
    },
    null,
    context.subscriptions,
  );
}

/**
 * Whether the settings exclude a resource from the progressions.
 *
 * @see _proofs/Proofs/Listeners/Files/Ignore.lean
 */
export function shouldIgnoreUri(uri: vscode.Uri): boolean {
  if (uri.scheme !== "file") {
    return true;
  }

  if (ignoredDirectoryNames.size === 0 && ignoredFileNames.size === 0) {
    refreshIgnoredMatchers();
  }

  const normalizedPath = path.normalize(uri.fsPath);
  const segments = normalizedPath.split(path.sep);

  if (segments.some((segment) => ignoredDirectoryNames.has(segment))) {
    return true;
  }

  const fileName = path.basename(normalizedPath).toLowerCase();
  return ignoredFileNames.has(fileName);
}

/** Time after a rename during which the watcher may report it. */
const RENAME_ECHO_MS = 5000;

type WatchedChange = "create" | "delete";

/** Expiry time of the watcher events expected from renames, by path. */
const renameEchoes: Record<WatchedChange, Map<string, number>> = {
  create: new Map(),
  delete: new Map(),
};

/**
 * Whether a watcher event was caused by a rename. Any other event cancels the
 * opposite expectation for its path.
 */
function isRenameEcho(change: WatchedChange, uri: vscode.Uri): boolean {
  if (Date.now() <= (renameEchoes[change].get(uri.fsPath) ?? 0)) {
    return true;
  }
  renameEchoes[change === "create" ? "delete" : "create"].delete(uri.fsPath);
  return false;
}

/** Longest time between two watcher events reporting the same change. */
const REPEAT_WINDOW_MS = 500;

/** Last watcher event of each path, oldest first. */
const recentChanges = new Map<string, { change: WatchedChange; at: number }>();

/** Whether a watcher event repeats the previous one of its path. */
function isRepeatedChange(change: WatchedChange, uri: vscode.Uri): boolean {
  const now = Date.now();
  for (const [path, { at }] of recentChanges) {
    if (now - at <= REPEAT_WINDOW_MS) {
      break;
    }
    recentChanges.delete(path);
  }
  const last = recentChanges.get(uri.fsPath);
  recentChanges.delete(uri.fsPath);
  recentChanges.set(uri.fsPath, { change, at: now });
  return last?.change === change && now - last.at <= REPEAT_WINDOW_MS;
}

export namespace fileListeners {
  /** Registers the listeners. */
  export function activate(context: vscode.ExtensionContext): void {
    if (config.isListenerEnabled(constants.listeners.FILES)) {
      logger.info("Starting file events listeners");

      refreshIgnoredMatchers();

      const resourcesWatcher = vscode.workspace.createFileSystemWatcher(
        "**/*",
        false,
        false,
        false,
      );

      resourcesWatcher.onDidCreate(
        handleCreateEvent,
        null,
        context.subscriptions,
      );
      resourcesWatcher.onDidDelete(
        handleDeleteEvent,
        null,
        context.subscriptions,
      );
      vscode.workspace.onWillRenameFiles(
        handleWillRenameEvent,
        null,
        context.subscriptions,
      );
      vscode.workspace.onDidRenameFiles(
        handleRenameEvent,
        null,
        context.subscriptions,
      );

      vscode.workspace.onDidChangeTextDocument(
        handleTextChangedEvent,
        null,
        context.subscriptions,
      );
      vscode.languages.onDidChangeDiagnostics(
        handleDiagnosticChangedEvent,
        null,
        context.subscriptions,
      );

      logger.debug("File listeners activated");
    } else {
      logger.info("File listeners are disabled");
    }
  }

  /**
   * Counts a created file or directory.
   *
   * @see _proofs/Proofs/Listeners/Files/Repeats.lean
   */
  export async function handleCreateEvent(uri: vscode.Uri): Promise<void> {
    if (
      shouldIgnoreUri(uri) ||
      isRepeatedChange("create", uri) ||
      isRenameEcho("create", uri)
    ) {
      return;
    }

    const stats = await vscode.workspace.fs.stat(uri);
    if (stats.type === vscode.FileType.File) {
      await ProgressionController.increaseProgression(
        constants.criteria.FILES_CREATED,
      );

      const extension = path.extname(uri.fsPath);
      const language: string = constants.labels.LANGUAGES_EXTENSIONS[extension];
      if (language) {
        const languageCriteria =
          constants.criteria.FILES_CREATED_LANGUAGE.replace("%s", language);
        await ProgressionController.increaseProgression(languageCriteria);
      }
    } else if (stats.type === vscode.FileType.Directory) {
      await ProgressionController.increaseProgression(
        constants.criteria.DIRECTORY_CREATED,
      );
    }
  }

  /** Counts a deleted resource. */
  export async function handleDeleteEvent(uri: vscode.Uri): Promise<void> {
    if (
      shouldIgnoreUri(uri) ||
      isRepeatedChange("delete", uri) ||
      isRenameEcho("delete", uri)
    ) {
      return;
    }

    await ProgressionController.increaseProgression(
      constants.criteria.RESOURCE_DELETED,
    );
  }

  /**
   * Records the watcher events upcoming renames will cause.
   *
   * @see _proofs/Proofs/Listeners/Files/Rename.lean
   */
  export function handleWillRenameEvent(
    event: Pick<vscode.FileWillRenameEvent, "files">,
  ): void {
    const now = Date.now();
    for (const echoes of Object.values(renameEchoes)) {
      for (const [path, expires] of echoes) {
        if (expires < now) {
          echoes.delete(path);
        }
      }
    }
    for (const { oldUri, newUri } of event.files) {
      renameEchoes.delete.set(oldUri.fsPath, now + RENAME_ECHO_MS);
      renameEchoes.create.set(newUri.fsPath, now + RENAME_ECHO_MS);
    }
  }

  /** Counts the renamed files. */
  export async function handleRenameEvent(
    event: vscode.FileRenameEvent,
  ): Promise<void> {
    const relevantFileCount = event.files.filter(
      ({ oldUri, newUri }) =>
        !shouldIgnoreUri(oldUri) && !shouldIgnoreUri(newUri),
    ).length;

    if (relevantFileCount === 0) {
      return;
    }

    await ProgressionController.increaseProgression(
      constants.criteria.FILES_RENAMED,
      relevantFileCount,
    );
  }

  /** Counts the lines of code and of comments added by a document change. */
  export async function handleTextChangedEvent(
    event: vscode.TextDocumentChangeEvent,
  ): Promise<void> {
    if (shouldIgnoreUri(event.document.uri)) {
      return;
    }

    const language =
      constants.labels.LANGUAGES_EXTENSIONS[
        path.extname(event.document.fileName)
      ];
    if (language) {
      let totalLinesAdded = 0;
      let totalCommentLinesAdded = 0;
      for (const change of event.contentChanges) {
        totalLinesAdded += countLinesAdded(change);
        totalCommentLinesAdded += countCommentLinesAdded(
          change,
          event.document,
        );
      }

      if (totalLinesAdded > 0) {
        await ProgressionController.increaseProgression(
          constants.criteria.LINES_OF_CODE_LANGUAGE.replace("%s", language),
          totalLinesAdded,
        );
        await ProgressionController.increaseProgression(
          constants.criteria.LINES_OF_CODE,
          totalLinesAdded,
        );
      }

      if (totalCommentLinesAdded > 0) {
        await ProgressionController.increaseProgression(
          constants.criteria.LINES_OF_COMMENTS,
          totalCommentLinesAdded,
        );
      }
    }
  }

  function countLinesAdded(
    change: vscode.TextDocumentContentChangeEvent,
  ): number {
    if (change.text.includes("\n")) {
      const nonEmptyLinesCount = change.text
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0).length;

      if (nonEmptyLinesCount > 0) {
        return nonEmptyLinesCount;
      }
      return 1;
    }
    return 0;
  }

  function isCommentLine(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed) {
      return false;
    }
    if (trimmed.startsWith("//") || trimmed.startsWith("/*")) {
      return true;
    }
    // Block comment continuation or end
    if (
      trimmed[0] === "*" &&
      (trimmed.length === 1 || trimmed[1] === " " || trimmed[1] === "/")
    ) {
      return true;
    }
    return (
      trimmed.startsWith("#") ||
      trimmed.startsWith("--") ||
      trimmed.startsWith("%") ||
      trimmed.startsWith("<!--") ||
      trimmed.startsWith("-->")
    );
  }

  /**
   * Counts the comment lines a change adds.
   *
   * @see _proofs/Proofs/Listeners/Files/Lines.lean
   */
  function countCommentLinesAdded(
    change: vscode.TextDocumentContentChangeEvent,
    document: vscode.TextDocument,
  ): number {
    if (!change.text.includes("\n")) {
      return 0;
    }
    // New line: check the line the cursor was on
    if (change.text.trim().length === 0) {
      return isCommentLine(document.lineAt(change.range.start.line).text)
        ? 1
        : 0;
    }
    return change.text.split(/\r?\n/).filter((line) => isCommentLine(line))
      .length;
  }

  const fileErrorCounts = new Map<string, number>();

  /** Whether a file exists and is shown in a tab. */
  function isOpenFile(uri: vscode.Uri): boolean {
    return (
      fs.existsSync(uri.fsPath) &&
      vscode.window.tabGroups.all.some((group) =>
        group.tabs.some(
          (tab) =>
            (tab.input as { uri?: vscode.Uri } | undefined)?.uri?.fsPath ===
            uri.fsPath,
        ),
      )
    );
  }
  /** Diagnostics events being processed, in order. */
  let diagnosticEventQueue: Promise<void> = Promise.resolve();

  export async function handleDiagnosticChangedEvent(
    event: vscode.DiagnosticChangeEvent,
  ): Promise<void> {
    diagnosticEventQueue = diagnosticEventQueue.then(() =>
      processDiagnosticChangedEvent(event),
    );
    await diagnosticEventQueue;
  }

  /**
   * Counts the errors fixed since the previous diagnostics of each resource.
   *
   * @see _proofs/Proofs/Listeners/Files/Diagnostics.lean
   */
  async function processDiagnosticChangedEvent(
    event: vscode.DiagnosticChangeEvent,
  ): Promise<void> {
    try {
      let totalErrorsFixed = 0;
      for (const uri of event.uris) {
        if (shouldIgnoreUri(uri)) {
          continue;
        }
        // Closed or deleted: its diagnostics are cleared, not fixed
        if (!isOpenFile(uri)) {
          fileErrorCounts.delete(uri.fsPath);
          continue;
        }

        const errorCount = vscode.languages
          .getDiagnostics(uri)
          .filter(
            (diagnostic) =>
              diagnostic.severity === vscode.DiagnosticSeverity.Error,
          ).length;
        const filePath = uri.fsPath;
        const previousErrorCount = fileErrorCounts.get(filePath);
        if (
          previousErrorCount !== undefined &&
          errorCount < previousErrorCount
        ) {
          totalErrorsFixed += previousErrorCount - errorCount;
        }
        fileErrorCounts.set(filePath, errorCount);
      }

      if (totalErrorsFixed > 0) {
        await ProgressionController.increaseProgression(
          constants.criteria.ERRORS_FIXED,
          totalErrorsFixed,
        );
      }
    } catch (err) {
      logger.error(`Failed to process diagnostics change event: ${err}`);
    }
  }
}
