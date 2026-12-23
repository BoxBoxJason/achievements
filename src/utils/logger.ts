/**
 * Logger module for achievements
 * @author BoxBoxJason
 * @date 2024-11-13
 */

import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { config } from "../config/config";

export namespace logger {
  // Log levels
  export const LOG_LEVELS = {
    DEBUG: 0,
    INFO: 1,
    WARN: 2,
    ERROR: 3,
    FATAL: 4,
  } as const;

  export const LOG_LEVELS_SLUG = {
    DEBUG: "DEBUG",
    INFO: "INFO",
    WARN: "WARN",
    ERROR: "ERROR",
    FATAL: "FATAL",
  } as const;

  // Log levels in order
  const logLevels = ["DEBUG", "INFO", "WARN", "ERROR", "FATAL"];

  // Default log level is INFO
  let logLevel = 1;

  // File logging settings
  const LOG_FILENAME = "extension.log";
  let logFilePath = path.join(__dirname, LOG_FILENAME);
  const maxFileSizeBytes = 15 * 1024 * 1024; // 15 MB
  const outputChannel = vscode.window.createOutputChannel("Achievements Logs");
  let ensuredLogDir: string | undefined;

  /**
   * Sets the log level for the logger
   *
   * @memberof logger
   * @function setLogLevel
   *
   * @param level the log level to set
   * @returns void
   */
  export function setLogLevel(level: string) {
    if (logLevels.includes(level)) {
      logLevel = logLevels.indexOf(level.toUpperCase());
    } else {
      warn(`Invalid log level: ${level}, using default log level: INFO`);
    }
  }

  /**
   * Sets the log directory for the logger
   *
   * @memberof logger
   * @function setLogDir
   *
   * @param directory the directory to set
   * @returns whether the directory is usable
   */
  export function setLogDir(directory: string): boolean {
    try {
      fs.mkdirSync(directory, { recursive: true });
      logFilePath = path.join(directory, LOG_FILENAME);
      ensuredLogDir = directory;
      return true;
    } catch (error) {
      // Called during activation, before any command is registered: an
      // unwritable directory must not take the whole extension down, file
      // logging simply stays where it was and the output channel still works.
      outputChannel.appendLine(
        `${LOG_LEVELS_SLUG.ERROR}: Failed to use log directory ${directory}: ${
          (error as Error).message
        }`,
      );
    }
    return false;
  }

  /**
   * Logs a debug message (if log level allows)
   *
   * @memberof logger
   * @function debug
   *
   * @param {any[]} args - The message to log
   * @returns void
   */
  export function debug(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.DEBUG) {
      logMessage(LOG_LEVELS_SLUG.DEBUG, ...args);
    }
  }

  /**
   * Logs an info message (if log level allows)
   *
   * @memberof logger
   * @function info
   *
   * @param {any[]} args - The message to log
   * @returns void
   */
  export function info(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.INFO) {
      logMessage(LOG_LEVELS_SLUG.INFO, ...args);
    }
  }

  /**
   * Logs a notification message and shows a notification (if enabled)
   *
   * @memberof logger
   * @function notify
   *
   * @param {any[]} args - The message to log
   * @returns void
   */
  export function notify(...args: unknown[]) {
    if (config.notificationsEnabled()) {
      vscode.window.showInformationMessage(args.join(" "));
    }
    if (logLevel <= LOG_LEVELS.INFO) {
      logMessage(LOG_LEVELS_SLUG.INFO, ...args);
    }
  }

  /**
   * Logs a warning message (if log level allows)
   *
   * @memberof logger
   * @function warn
   *
   * @param {any[]} args - The message to log
   * @returns void
   */
  export function warn(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.WARN) {
      logMessage(LOG_LEVELS_SLUG.WARN, ...args);
    }
  }

  /**
   * Logs an error message (if log level allows). Does not surface a UI
   * notification: most errors logged this way are internal failures the
   * user cannot act on. Use `showError` for the rare user-actionable case.
   *
   * @memberof logger
   * @function error
   *
   * @param {any[]} args - The message to log
   * @returns void
   */
  export function error(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.ERROR) {
      logMessage(LOG_LEVELS_SLUG.ERROR, ...args);
    }
  }

  /**
   * Logs an error message and, if notifications are enabled, surfaces it as
   * an error notification. Reserve this for errors the user genuinely needs
   * to see and can act on.
   *
   * @memberof logger
   * @function showError
   *
   * @param {any[]} args - The message to log and display
   * @returns void
   */
  export function showError(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.ERROR) {
      logMessage(LOG_LEVELS_SLUG.ERROR, ...args);
    }
    if (config.notificationsEnabled()) {
      vscode.window.showErrorMessage(args.join(" "));
    }
  }

  /**
   * Logs a fatal message (if log level allows)
   *
   * @memberof logger
   * @function fatal
   *
   * @param {any[]} args - The message to log
   * @returns void
   */
  export function fatal(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.FATAL) {
      logMessage(LOG_LEVELS_SLUG.FATAL, ...args);
      vscode.window.showErrorMessage(args.join(" "));
    }
  }

  /**
   * Logs a message to the console, file, and output channel
   *
   * @memberof logger
   * @function logMessage
   *
   * @param {string} level - The log level
   * @param {any[]} args - The message to log
   * @returns void
   */
  function logMessage(level: string, ...args: unknown[]) {
    const timestamp = getFormattedTime();
    const logMessage = `ACHIEVEMENTS ${timestamp}: ${level}: ${args
      .map((arg) => formatArg(arg))
      .join(" ")}`;

    outputChannel.appendLine(logMessage);
    logToFile(logMessage);
  }

  /**
   * Formats an argument for logging
   *
   * @memberof logger
   * @function formatArg
   *
   * @param {any}
   * @returns {string} the formatted argument
   */
  function formatArg(arg: unknown): string {
    if (typeof arg === "object") {
      try {
        return JSON.stringify(arg);
      } catch {
        return "[Object]";
      }
    }
    return String(arg);
  }

  /**
   * Logs a message to a file and rotates the log if necessary
   *
   * @memberof logger
   * @function logToFile
   *
   * @param {string} message - The message to log
   * @returns void
   */
  function logToFile(message: string) {
    try {
      const logDir = path.dirname(logFilePath);
      if (logDir !== ensuredLogDir) {
        fs.mkdirSync(logDir, { recursive: true });
        ensuredLogDir = logDir;
      }
      rotateLogFile();
      fs.appendFile(logFilePath, message + "\n", (error) => {
        if (error) {
          outputChannel.appendLine(
            `${LOG_LEVELS_SLUG.ERROR}: Failed to write log to file: ${error.message}`,
          );
        }
      });
    } catch (error) {
      outputChannel.appendLine(
        `${LOG_LEVELS_SLUG.ERROR}: Failed to write log to file: ${
          (error as Error).message
        }`,
      );
    }
  }

  /**
   * Rotates the log file by renaming it with a timestamp
   *
   * @memberof logger
   * @function rotateLogFile
   *
   * @returns void
   */
  function rotateLogFile() {
    if (!fs.existsSync(logFilePath)) {
      return;
    }
    const stats = fs.statSync(logFilePath);
    if (!stats.isFile()) {
      logger.error(`Failed to rotate log file: ${logFilePath} is not a file`);
      return;
    } else if (stats.size < maxFileSizeBytes) {
      return;
    } else {
      const rotatedLogFilePath = logFilePath.replace(
        /\.log$/,
        `_${Date.now()}.log`,
      );
      try {
        fs.renameSync(logFilePath, rotatedLogFilePath);
        info(`Rotated log file to ${rotatedLogFilePath}`);
      } catch (error) {
        logger.error(`Failed to rotate log file: ${(error as Error).message}`);
      }
    }
  }

  /**
   * Returns the current time in a formatted string
   *
   * @memberof logger
   * @function getFormattedTime
   *
   * @returns {string} the formatted time
   */
  function getFormattedTime(): string {
    const date = new Date();
    return date.toISOString().replace("T", " ").slice(0, 19);
  }
}

export default logger;
