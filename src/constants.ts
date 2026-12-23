/** Constants shared by the extension and the webview. */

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

/** Shared constants. */
export namespace constants {
  export const enum category {
    FILES = "files",
    GIT = "git",
    PRODUCTIVITY = "productivity",
    VSCODE = "vscode",
  }

  export enum criteria {
    LINES_OF_CODE = "linesOfCodeCount",
    LINES_OF_CODE_LANGUAGE = "linesOfCodeCount_%s",
    LINES_OF_COMMENTS = "linesOfCommentsCount",
    NUMBER_OF_PASTES = "pastesCount",
    MULTI_CURSOR_PASTES = "multiCursorPastesCount",
    ERRORS_FIXED = "errorsFixedCount",
    DIRECTORY_CREATED = "directoryCreatedCount",
    FILES_CREATED = "filesCreatedCount",
    FILES_CREATED_LANGUAGE = "filesCreatedCount_%s",
    RESOURCE_DELETED = "resourceDeletedCount",
    FILES_RENAMED = "filesRenamedCount",
    COMMITS = "commitsCount",
    BRANCHES_CREATED = "branchesCreatedCount",
    MERGES_AND_REBASES = "mergesAndRebasesCount",
    AMENDS = "amendsCount",
    WORKTREES_CREATED = "worktreesCreatedCount",

    CURRENT_CONNECTION_STREAK = "currentConnectionStreak",
    MAX_CONNECTION_STREAK = "maxConnectionStreak",
    LAST_STREAK_DATE = "lastStreakDate",
    PUSHES = "pushesCount",
    NUMBER_OF_SIMULTANEOUS_TABS = "simultaneousTabsCount",
    NUMBER_OF_SIMULTANEOUS_EDITOR_GROUPS = "simultaneousEditorGroupsCount",
    MULTI_CURSOR_SESSIONS = "multiCursorSessionsCount",
    TERMINALS_OPENED = "terminalsOpenedCount",
    // Local time
    NIGHT_OWL_SESSIONS = "nightOwlSessionsCount",
    LAST_NIGHT_OWL_DATE = "lastNightOwlDate",
    // Local time
    EARLY_BIRD_SESSIONS = "earlyBirdSessionsCount",
    LAST_EARLY_BIRD_DATE = "lastEarlyBirdDate",
    NUMBER_OF_SIMULTANEOUS_WORKSPACE_FOLDERS = "simultaneousWorkspaceFoldersCount",
    REMOTE_TIME_SPENT = "remoteTimeSpentCount",
    DAILY_TIME_SPENT = "dailyTimeSpentCount",
    TWO_WEEKS_TIME_SPENT = "twoWeeksTimeSpentCount",
    MONTHLY_TIME_SPENT = "monthlyTimeSpentCount",
    YEARLY_TIME_SPENT = "yearlyTimeSpentCount",
    TOTAL_TIME_SPENT = "totalTimeSpentCount",
    EXTENSIONS_INSTALLED = "extensionsInstalledCount",
    EXTENSIONS_OUTDATED = "extensionsOutdatedCount",
    THEMES_INSTALLED = "themesInstalledCount",
    THEME_CHANGED = "themeChangedCount",
    DEBUGGER_SESSIONS = "debuggerSessionsCount",
    BREAKPOINTS = "breakpointsCount",
    // VS Code tasks run, failed (exit code != 0) and successful (exit code == 0)
    TERMINAL_TASKS = "taskCommandsCount",
    FAILED_TERMINAL_TASKS = "failedTaskCommandsCount",
    SUCCESSFUL_TERMINAL_TASKS = "successfulTaskCommandsCount",
    EXP = "expCount",
  }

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
