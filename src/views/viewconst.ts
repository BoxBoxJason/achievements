import { constants } from "../constants";

/** Path segments of an icon under `assets`, by icon key. */
type IconSet = Record<string, string[]>;

function iconSet(folder: string, files: Record<string, string>): IconSet {
  return Object.fromEntries(
    Object.entries(files).map(([key, file]) => [
      key,
      ["icons", ...folder.split("/"), file],
    ]),
  );
}

/** Icons of the per-language achievements, named after the language. */
function languageIcons(kind: "speaker" | "creator"): IconSet {
  const fileNames: Record<string, string> = { "c++": "cpp", "c#": "csharp" };
  return iconSet(
    `achievements/${kind}`,
    Object.fromEntries(
      constants.labels.LANGUAGES.map((language) => [
        `${language}_${kind}`.toUpperCase(),
        `${fileNames[language] ?? language}.png`,
      ]),
    ),
  );
}

export namespace webview {
  export enum commands {
    // Responses sent from the extension to the webview
    DISPLAY_ACHIEVEMENT_CHAINS = "achievement-chains-display",
    DISPLAY_ACHIEVEMENT_CHAIN_TIERS = "achievement-chain-tiers-display",
    DISPLAY_ACHIEVEMENTS_FILTERS = "achievements-set-filters",
    SET_PROFILE = "profile-set",
    // Requests sent from the webview to the extension
    RETRIEVE_ACHIEVEMENT_CHAINS = "achievement-chains-select",
    RETRIEVE_ACHIEVEMENT_CHAIN_TIERS = "achievement-chain-tiers-select",
    RETRIEVE_ACHIEVEMENTS_FILTERS = "achievements-select-filters",
    RETRIEVE_PROFILE = "profile-select",
  }

  export enum fonts {
    HEADER_FONT = "Impact, Haettenschweiler, Arial Narrow Bold, sans-serif",
  }

  export const DEFAULT_USER = "Guest";

  export const icons = {
    pusheen: iconSet("pusheen", {
      PUSHEEN_BASE: "base.png",
      PUSHEEN_ERROR: "error.png",
      PUSHEEN_HEART: "holding_heart.png",
      PUSHEEN_TROPHY: "holding_trophy.png",
      PUSHEEN_LOAF: "loaf_base.png",
      PUSHEEN_LOAF_HAT: "loaf_hat.png",
    }),
    achievements: {
      speaker: languageIcons("speaker"),
      creator: languageIcons("creator"),
      git: iconSet("achievements/git", {
        GIT_AMEND: "amend.png",
        GIT_BRANCH: "branch.png",
        GIT_COMMIT: "commit.png",
        GIT_MERGE: "merge.png",
        GIT_PUSH: "push.png",
        GIT_WORKTREE: "branch.png",
      }),
      terminal: iconSet("achievements/terminal", {
        TERMINAL_TASK: "task.jpg",
        TERMINAL_TASK_SUCCESS: "success.jpg",
        TERMINAL_TASK_FAIL: "fail.jpg",
        PORTAL_OPENER: "portal.png",
      }),
      file: iconSet("achievements/file", {
        FILE_CREATOR: "file.png",
        FILE_RENAMED: "renamed.png",
        DIRECTORY_CREATOR: "directory.png",
        RESOURCE_DELETED: "deleted.png",
      }),
      debug: iconSet("achievements/debug", {
        DEBUGGER_SESSION: "session.png",
        DEBUGGER_BREAKPOINT: "breakpoint.png",
      }),
      shortcut: iconSet("achievements/shortcut", {
        COPY_NINJA: "copy_ninja.png",
        SHADOW_CLONE: "copy_ninja.png",
      }),
      extension: iconSet("achievements/extension", {
        PIMP_MY_RIDE: "theme.jpg",
        CHAMELEON: "chameleon.png",
        EXTENSION_MASTER: "extension.png",
        EXTENSION_OUTDATED: "deprecated.png",
      }),
      productivity: iconSet("achievements/productivity", {
        CODE_MONKEY: "code_monkey.png",
        CODE_COMMENTATOR: "comment.png",
        TAB_HOARDER: "tab.png",
        SPLIT_PERSONALITY: "split_personality.png",
        MULTI_CURSOR: "multi_cursor.png",
        NIGHT_OWL: "owl.png",
        EARLY_BIRD: "bird.png",
        ERROR_FIXER: "fix.png",
        SHOWER_AVOIDER: "shower.png",
        CONNECTION_STREAK: "streak.png",
        REMOTE_WORKER: "satellite.png",
        MULTI_TASKER: "multitasker.png",
      }),
    },
  };
}

export namespace queries {
  export const VALID_SORT_CRITERIA = [
    "achieved",
    "title",
    "category",
    '"group"',
    "achievedAt",
    "tier",
    "exp",
  ];

  // Status filter values of a tier chain, see AchievementChainStatus
  export const VALID_CHAIN_STATUSES: readonly string[] = [
    "unlocked",
    "remaining",
    "completed",
  ];
}
