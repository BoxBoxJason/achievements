/**
 * constants module stores the shared constants for the achievements extension
 *
 * @author BoxBoxJason
 */

/** Tracked languages, with the extensions of their files. */
const LANGUAGE_EXTENSIONS: Record<string, string[]> = {
  java: [".java"],
  python: [".py"],
  javascript: [".js"],
  typescript: [".ts"],
  ada: [".ada"],
  c: [".c", ".h"],
  "c++": [".cpp", ".hpp"],
  "c#": [".cs"],
  ruby: [".rb"],
  php: [".php"],
  swift: [".swift"],
  kotlin: [".kt", ".kts"],
  go: [".go"],
  rust: [".rs"],
  html: [".html", ".htm"],
  css: [".css"],
  scss: [".scss", ".sass"],
  less: [".less"],
  vue: [".vue"],
  react: [".jsx", ".tsx"],
  sql: [".sql"],
  shell: [".sh", ".bash", ".zsh"],
  powershell: [".ps1", ".psm1"],
  cobol: [".cbl", ".cob"],
  fortran: [".f", ".f90", ".f95"],
  pascal: [".pas", ".pp"],
  perl: [".pl", ".pm"],
  lua: [".lua"],
  matlab: [".mat"],
  "objective-c": [".m"],
  scala: [".scala", ".sc"],
  haskell: [".hs", ".lhs"],
  r: [".r", ".R"],
  markdown: [".md"],
  yaml: [".yaml", ".yml"],
  toml: [".toml"],
  assembly: [".asm", ".a51"],
};

/**
 * Constants for the achievements extension
 *
 * @namespace constants
 */
export namespace constants {
  //////////////////////// CATEGORIES ////////////////////////
  export const enum category {
    FILES = "files",
    GIT = "git",
    PRODUCTIVITY = "productivity",
    VSCODE = "vscode",
  }

  //////////////////////// CRITERIAS ////////////////////////
  export enum criteria {
    // Lines of code
    LINES_OF_CODE = "linesOfCodeCount",
    // Lines of code per language
    LINES_OF_CODE_LANGUAGE = "linesOfCodeCount_%s",
    // Lines of comment
    LINES_OF_COMMENTS = "linesOfCommentsCount",
    // Number of pastes
    NUMBER_OF_PASTES = "pastesCount",
    // Pastes into several cursors at once
    MULTI_CURSOR_PASTES = "multiCursorPastesCount",
    // Errors fixed
    ERRORS_FIXED = "errorsFixedCount",
    // Directory created
    DIRECTORY_CREATED = "directoryCreatedCount",
    // Files created
    FILES_CREATED = "filesCreatedCount",
    // Files created per language
    FILES_CREATED_LANGUAGE = "filesCreatedCount_%s",
    // Resource deleted
    RESOURCE_DELETED = "resourceDeletedCount",
    // Files renamed
    FILES_RENAMED = "filesRenamedCount",
    // Number of commits
    COMMITS = "commitsCount",
    BRANCHES_CREATED = "branchesCreatedCount",
    MERGES_AND_REBASES = "mergesAndRebasesCount",
    AMENDS = "amendsCount",
    WORKTREES_CREATED = "worktreesCreatedCount",

    // Connection streak
    CURRENT_CONNECTION_STREAK = "currentConnectionStreak",
    MAX_CONNECTION_STREAK = "maxConnectionStreak",
    LAST_STREAK_DATE = "lastStreakDate",
    PUSHES = "pushesCount",
    // Opened tabs
    NUMBER_OF_SIMULTANEOUS_TABS = "simultaneousTabsCount",
    // Opened editor groups (split editors)
    NUMBER_OF_SIMULTANEOUS_EDITOR_GROUPS = "simultaneousEditorGroupsCount",
    // Multi-cursor editing sessions
    MULTI_CURSOR_SESSIONS = "multiCursorSessionsCount",
    // Terminals opened
    TERMINALS_OPENED = "terminalsOpenedCount",
    // Coding sessions started late at night (local time)
    NIGHT_OWL_SESSIONS = "nightOwlSessionsCount",
    LAST_NIGHT_OWL_DATE = "lastNightOwlDate",
    // Coding sessions started early in the morning (local time)
    EARLY_BIRD_SESSIONS = "earlyBirdSessionsCount",
    LAST_EARLY_BIRD_DATE = "lastEarlyBirdDate",
    // Opened workspace folders (multi-root workspaces)
    NUMBER_OF_SIMULTANEOUS_WORKSPACE_FOLDERS = "simultaneousWorkspaceFoldersCount",
    // Time spent connected to a remote / container development window
    REMOTE_TIME_SPENT = "remoteTimeSpentCount",
    // Time spent (daily)
    DAILY_TIME_SPENT = "dailyTimeSpentCount",
    // Time spent (bi-monthly)
    TWO_WEEKS_TIME_SPENT = "twoWeeksTimeSpentCount",
    // Time spent (monthly)
    MONTHLY_TIME_SPENT = "monthlyTimeSpentCount",
    // Time spent (yearly)
    YEARLY_TIME_SPENT = "yearlyTimeSpentCount",
    // Time spent (total)
    TOTAL_TIME_SPENT = "totalTimeSpentCount",
    // Extensions installed
    EXTENSIONS_INSTALLED = "extensionsInstalledCount",
    // Outdated extensions
    EXTENSIONS_OUTDATED = "extensionsOutdatedCount",
    // Themes installed
    THEMES_INSTALLED = "themesInstalledCount",
    // Theme changed
    THEME_CHANGED = "themeChangedCount",
    // Debugger sessions started
    DEBUGGER_SESSIONS = "debuggerSessionsCount",
    // Breakpoints created
    BREAKPOINTS = "breakpointsCount",
    // VSCode tasks commands executed
    TERMINAL_TASKS = "taskCommandsCount",
    // VSCode tasks commands failed (exit code != 0)
    FAILED_TERMINAL_TASKS = "failedTaskCommandsCount",
    // VSCode tasks commands successful (exit code == 0)
    SUCCESSFUL_TERMINAL_TASKS = "successfulTaskCommandsCount",
    EXP = "expCount",
  }

  //////////////////////// LABELS ////////////////////////
  export const labels = {
    LINES_OF_CODE: "lines of code",
    LINES_OF_COMMENTS: "lines of comments",
    NUMBER_OF_PASTES: "number of pastes",
    ERRORS_FIXED: "errors fixed",
    RESOURCE_CREATED: "resource created",
    RESOURCE_DELETED: "resource deleted",
    COMMITS: "commits",
    BRANCHES: "branches",
    WORKTREES: "worktrees",
    MERGES_AND_REBASES: "merges and rebases",
    AMENDS: "amends",
    PUSHES: "pushes",
    TABS: "tabs",
    EDITOR_GROUPS: "editor groups",
    MULTI_CURSOR: "multi-cursor",
    WORKSPACE_FOLDERS: "workspace folders",
    REMOTE: "remote",
    TIME: "time",
    EXTENSIONS: "extensions",
    THEMES: "themes",
    DEBUGGER: "debugger",
    TERMINAL: "terminal",
    LANGUAGES: Object.keys(LANGUAGE_EXTENSIONS),
    /** Language of a file extension. */
    LANGUAGES_EXTENSIONS: Object.fromEntries(
      Object.entries(LANGUAGE_EXTENSIONS).flatMap(([language, extensions]) =>
        extensions.map((extension) => [extension, language]),
      ),
    ) as Record<string, string>,
  } as const;

  export const listeners = {
    DEBUG: "debug",
    EXTENSIONS: "extensions",
    FILES: "files",
    GIT: "git",
    SHORTCUTS: "shortcuts",
    TABS: "tabs",
    TASKS: "tasks",
    TIME: "time",
  } as const;

  export const ignore = {
    DEFAULT_FILES: [
      "package-lock.json",
      "yarn.lock",
      "pnpm-lock.yaml",
      "bun.lockb",
      ".ds_store",
      "thumbs.db",
    ],
    DEFAULT_DIRECTORIES: [".git", ".svn", ".hg", ".jj", "node_modules"],
  } as const;
}
