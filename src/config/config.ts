/** Extension settings. */

import path from "path";
import logger from "../utils/logger";
import * as vscode from "vscode";
import { webview } from "../views/viewconst";

/** How an unlocked achievement is announced. */
export type CelebrationStyle = "mascot" | "notification";

/** Settings of the extension, JSON serializable. */
export interface Config {
  enabled: boolean;
  logLevel: string;
  notifications: boolean;
  celebrationStyle: CelebrationStyle;
  logDirectory: string;
  username: string;
  checkOutdatedExtensions: boolean;
  listeners: {
    debug: boolean;
    extensions: boolean;
    files: boolean;
    git: boolean;
    shortcuts: boolean;
    tabs: boolean;
    tasks: boolean;
    time: boolean;
  };
}

let defaultLogDir = "";

/** Settings module. */
export namespace config {
  /** Applies the log settings and prompts for a username when none is set. */
  export function activate(context: vscode.ExtensionContext): void {
    defaultLogDir = path.join(context.globalStorageUri.fsPath, "logs");

    const config = getConfig();
    logger.setLogLevel(config.logLevel);
    if (!logger.setLogDir(config.logDirectory)) {
      logger.setLogDir(defaultLogDir);
    }

    if (config.username === webview.DEFAULT_USER) {
      void handleSetUsername();
    }
  }

  /** Prompts the user for a username. */
  async function handleSetUsername() {
    const selection = await vscode.window.showInformationMessage(
      "For a better experience, please set your username",
      "Set Username",
    );

    if (selection === "Set Username") {
      const username = await vscode.window.showInputBox({
        prompt: "Enter your username",
        placeHolder: webview.DEFAULT_USER,
        validateInput: (input) => {
          return input.trim() ? null : "Username cannot be empty";
        },
      });

      if (username) {
        setUsername(username);
      }
    }
  }

  /**
   * Resolves the log directory setting, the default one when it is not an absolute
   * path.
   */
  function resolveLogDirectory(directory: string): string {
    const trimmed = directory.trim();
    return path.isAbsolute(trimmed) ? trimmed : defaultLogDir;
  }

  /**
   * Returns the settings.
   *
   * @throws If the module has not been initialized
   */
  export function getConfig(): Readonly<Config> {
    const extensionRawConfig =
      vscode.workspace.getConfiguration("achievements");
    const extensionConfig: Config = {
      enabled: extensionRawConfig.get<boolean>("enabled", true),
      logLevel: extensionRawConfig.get<string>("logLevel", "info"),
      notifications: extensionRawConfig.get<boolean>("notifications", true),
      celebrationStyle:
        extensionRawConfig.get<string>("celebrationStyle", "mascot") ===
        "notification"
          ? "notification"
          : "mascot",
      logDirectory: resolveLogDirectory(
        extensionRawConfig.get<string>("logDirectory", ""),
      ),
      username: extensionRawConfig
        .get<string>("username", webview.DEFAULT_USER)
        .trim(),
      checkOutdatedExtensions: extensionRawConfig.get<boolean>(
        "checkOutdatedExtensions",
        false,
      ),
      listeners: {
        debug: extensionRawConfig.get<boolean>("listeners.debug", true),
        extensions: extensionRawConfig.get<boolean>(
          "listeners.extensions",
          true,
        ),
        files: extensionRawConfig.get<boolean>("listeners.files", true),
        git: extensionRawConfig.get<boolean>("listeners.git", true),
        shortcuts: extensionRawConfig.get<boolean>(
          "listeners.shortcuts",
          true,
        ),
        tabs: extensionRawConfig.get<boolean>("listeners.tabs", true),
        tasks: extensionRawConfig.get<boolean>("listeners.tasks", true),
        time: extensionRawConfig.get<boolean>("listeners.time", true),
      },
    };
    return extensionConfig;
  }

  /**
   * Toggles whether the extension is enabled.
   *
   * @throws If the module has not been initialized
   */
  export function enableExtension(): void {
    const config = getConfig();
    const enabled = !config.enabled;
    updateConfig("enabled", enabled);

    const enabledString = enabled ? "enabled" : "disabled";
    const enabledMessage = `Achievement ${enabledString}!`;
    logger.info(enabledMessage);
    vscode.window.showInformationMessage(enabledMessage);
  }

  /**
   * Whether notifications are enabled.
   *
   * @throws If the module has not been initialized
   */
  export function notificationsEnabled(): boolean {
    return getConfig().notifications;
  }

  /** Returns how unlocked achievements are announced. */
  export function getCelebrationStyle(): CelebrationStyle {
    return getConfig().celebrationStyle;
  }

  /**
   * Whether the installed extension ids may be sent to the VS Marketplace to find the
   * outdated ones.
   *
   * @throws If the module has not been initialized
   */
  export function checkOutdatedExtensionsEnabled(): boolean {
    return getConfig().checkOutdatedExtensions;
  }

  /**
   * Sets the username.
   *
   * @throws If the username is empty
   */
  export function setUsername(username: string): void {
    username = username.trim();
    if (!username) {
      logger.error("Username cannot be empty");
      throw new Error("username cannot be empty");
    }
    updateConfig("username", username);
    logger.info(`Username set to: ${username}`);
  }

  /**
   * Returns the username.
   *
   * @throws If the module has not been initialized
   */
  export function getUsername(): string {
    return getConfig().username;
  }

  function updateConfig(key: string, value: unknown) {
    const config = vscode.workspace.getConfiguration("achievements");
    config.update(key, value, vscode.ConfigurationTarget.Global);
  }

  export function isListenerEnabled(
    listener: keyof Config["listeners"],
  ): boolean {
    const listeners = getConfig().listeners;

    if (listener in listeners) {
      return listeners[listener];
    } else {
      logger.warn(`Listener "${listener}" does not exist`);
      return false;
    }
  }
}
