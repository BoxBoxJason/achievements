/** Logger writing to the output channel and a file. */

import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { config } from "../config/config";

export namespace logger {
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

  const logLevels = ["DEBUG", "INFO", "WARN", "ERROR", "FATAL"];

  let logLevel = 1;

  const LOG_FILENAME = "extension.log";
  let logFilePath = path.join(__dirname, LOG_FILENAME);
  const maxFileSizeBytes = 15 * 1024 * 1024; // 15 MB
  const outputChannel = vscode.window.createOutputChannel("Achievements Logs");
  let ensuredLogDir: string | undefined;

  /** Sets the lowest level logged. */
  export function setLogLevel(level: string) {
    if (logLevels.includes(level)) {
      logLevel = logLevels.indexOf(level.toUpperCase());
    } else {
      warn(`Invalid log level: ${level}, using default log level: INFO`);
    }
  }

  /**
   * Sets the directory of the log file, unchanged when it cannot be created.
   *
   * @param directory - The directory
   * @returns Whether the directory is usable
   */
  export function setLogDir(directory: string): boolean {
    try {
      fs.mkdirSync(directory, { recursive: true });
      logFilePath = path.join(directory, LOG_FILENAME);
      ensuredLogDir = directory;
      return true;
    } catch (error) {
      outputChannel.appendLine(
        `${LOG_LEVELS_SLUG.ERROR}: Failed to use log directory ${directory}: ${
          (error as Error).message
        }`,
      );
    }
    return false;
  }

  /** Logs a debug message. */
  export function debug(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.DEBUG) {
      logMessage(LOG_LEVELS_SLUG.DEBUG, ...args);
    }
  }

  /** Logs an info message. */
  export function info(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.INFO) {
      logMessage(LOG_LEVELS_SLUG.INFO, ...args);
    }
  }

  /** Logs a warning. */
  export function warn(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.WARN) {
      logMessage(LOG_LEVELS_SLUG.WARN, ...args);
    }
  }

  /** Logs an error. */
  export function error(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.ERROR) {
      logMessage(LOG_LEVELS_SLUG.ERROR, ...args);
    }
  }

  /** Logs an error and shows it as a notification, if they are enabled. */
  export function showError(...args: unknown[]) {
    if (logLevel <= LOG_LEVELS.ERROR) {
      logMessage(LOG_LEVELS_SLUG.ERROR, ...args);
    }
    if (config.notificationsEnabled()) {
      vscode.window.showErrorMessage(args.join(" "));
    }
  }

  /** Writes a message to every output. */
  function logMessage(level: string, ...args: unknown[]) {
    const timestamp = getFormattedTime();
    const logMessage = `ACHIEVEMENTS ${timestamp}: ${level}: ${args
      .map((arg) => formatArg(arg))
      .join(" ")}`;

    outputChannel.appendLine(logMessage);
    logToFile(logMessage);
  }

  /** Formats an argument as text. */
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

  /** Appends a message to the log file, rotating it when needed. */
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

  /** Renames the log file with a timestamp. */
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

  /** Returns the current time as text. */
  function getFormattedTime(): string {
    const date = new Date();
    return date.toISOString().replace("T", " ").slice(0, 19);
  }
}

export default logger;
