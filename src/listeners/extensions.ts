/** Extension and theme listeners. */

import * as vscode from "vscode";
import { ProgressionController } from "../database/controller/progressions";
import { constants } from "../constants";
import logger from "../utils/logger";
import { config } from "../config/config";

export namespace extensionsListeners {
  /** Updates the numbers of installed extensions and themes. */
  export async function checkExtensions(): Promise<void> {
    const extensionCount = vscode.extensions.all.length;
    await ProgressionController.updateProgression(
      constants.criteria.EXTENSIONS_INSTALLED,
      extensionCount,
      true,
    );

    const themesExtensionsCount = vscode.extensions.all.filter((extension) => {
      const contributes = extension.packageJSON.contributes;
      return contributes?.themes;
    }).length;
    await ProgressionController.updateProgression(
      constants.criteria.THEMES_INSTALLED,
      themesExtensionsCount,
      true,
    );
  }

  /**
   * Fetches the latest versions of extensions from the VS Marketplace.
   *
   * @param extensionIds - "publisher.name" identifiers
   * @returns Versions by lowercase identifier
   * @throws On network or API errors
   */
  async function fetchLatestExtensionVersions(
    extensionIds: string[],
  ): Promise<Map<string, string>> {
    const response = await fetch(
      "https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json;api-version=3.0-preview.1",
        },
        body: JSON.stringify({
          filters: [
            {
              criteria: extensionIds.map((id) => ({
                filterType: 7,
                value: id,
              })),
            },
          ],
          flags: 512,
        }),
        signal: AbortSignal.timeout(5000),
      },
    );

    if (!response.ok) {
      throw new Error(
        `Marketplace API returned ${response.status}: ${response.statusText}`,
      );
    }

    const data = (await response.json()) as {
      results?: Array<{
        extensions?: Array<{
          publisher?: { publisherName?: string };
          extensionName?: string;
          versions?: Array<{ version?: string }>;
        }>;
      }>;
    };

    const versionMap = new Map<string, string>();
    for (const ext of data.results?.[0]?.extensions ?? []) {
      const publisherName = ext.publisher?.publisherName ?? "";
      const extensionName = ext.extensionName ?? "";
      const version = ext.versions?.[0]?.version;
      if (publisherName && extensionName && version) {
        versionMap.set(
          `${publisherName}.${extensionName}`.toLowerCase(),
          version,
        );
      }
    }

    return versionMap;
  }

  /**
   * Updates the number of outdated extensions, unchanged when the VS Marketplace is
   * unreachable.
   */
  export async function checkOutdatedExtensions(): Promise<void> {
    try {
      const nonBuiltinExtensions = vscode.extensions.all.filter(
        (ext) => !ext.id.startsWith("vscode."),
      );

      if (nonBuiltinExtensions.length === 0) {
        await ProgressionController.updateProgression(
          constants.criteria.EXTENSIONS_OUTDATED,
          0,
          true,
        );
        return;
      }

      const extensionIds = nonBuiltinExtensions.map(
        (ext) =>
          `${ext.packageJSON.publisher as string}.${ext.packageJSON.name as string}`,
      );

      const latestVersions = await fetchLatestExtensionVersions(extensionIds);

      const outdatedCount = nonBuiltinExtensions.filter((ext) => {
        const id =
          `${ext.packageJSON.publisher as string}.${ext.packageJSON.name as string}`.toLowerCase();
        const latestVersion = latestVersions.get(id);
        return (
          latestVersion !== undefined &&
          latestVersion !== (ext.packageJSON.version as string)
        );
      }).length;

      await ProgressionController.updateProgression(
        constants.criteria.EXTENSIONS_OUTDATED,
        outdatedCount,
        true,
      );
    } catch (err) {
      logger.debug(`Unable to check for outdated extensions: ${String(err)}`);
    }
  }

  /** Counts a theme change. */
  export async function handleThemeChange(
    _event: vscode.ColorTheme,
  ): Promise<void> {
    await ProgressionController.increaseProgression(
      constants.criteria.THEME_CHANGED,
    );
  }

  /** Registers the listeners and counts the installed extensions. */
  export function activate(context: vscode.ExtensionContext): void {
    if (config.isListenerEnabled(constants.listeners.EXTENSIONS)) {
      logger.info("Starting extensions events listeners");

      vscode.extensions.onDidChange(
        checkExtensions,
        null,
        context.subscriptions,
      );

      if (config.checkOutdatedExtensionsEnabled()) {
        vscode.extensions.onDidChange(
          () =>
            checkOutdatedExtensions().catch((err: unknown) =>
              logger.error(err),
            ),
          null,
          context.subscriptions,
        );
      }

      vscode.window.onDidChangeActiveColorTheme(
        handleThemeChange,
        null,
        context.subscriptions,
      );

      logger.debug("Extensions listeners activated");

      checkExtensions().catch((err: unknown) => logger.error(err));

      // Sends the installed extension ids to the VS Marketplace
      if (config.checkOutdatedExtensionsEnabled()) {
        checkOutdatedExtensions().catch((err: unknown) => logger.error(err));
      }
    } else {
      logger.info("Extensions events listeners are disabled");
    }
  }
}
