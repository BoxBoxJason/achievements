/** Stacking templates: the achievements unlocked by reaching increasing values. */

import { constants } from "../../../constants";
import { StackingAchievementTemplate } from "../tables/Achievement";

const { criteria, labels } = constants;

type TierFunction = (tier: number) => number;

/** Tier thresholds, from the fastest growing to the slowest. */
const easy: TierFunction = (x) => 10 ** x;
const medium: TierFunction = (x) => 2 ** ((x + 2) >> 1) * 5 ** ((x + 1) >> 1);
const hard: TierFunction = (x) => 2 ** (x >> 1) * 5 ** ((x + 1) >> 1);
const infernal: TierFunction = (x) =>
  2 ** Math.max(0, (x - 1) >> 1) * 3 ** (x === 1 ? 1 : 0) * 5 ** (x >> 1);
const successor: TierFunction = (x) => x + 1;

/** What distinguishes a template from the others of its category. */
interface TemplateSpec {
  title: string;
  icon: string;
  group: string;
  criteria: string;
  thresholds: TierFunction;
  maxTier: number;
  /** `{n}` stands for the required value. */
  description: string;
  labels: string[];
  /** Experience of a tier, `infernal` by default. */
  exp?: TierFunction;
}

function perLanguage(spec: (language: string) => TemplateSpec): TemplateSpec[] {
  return Object.values(labels.LANGUAGES).map(spec);
}

function toTemplate(category: string, spec: TemplateSpec): StackingAchievementTemplate {
  return {
    title: `${spec.title} %d`,
    icon: spec.icon,
    category,
    group: spec.group,
    labels: [category, ...spec.labels],
    criterias: [spec.criteria],
    criteriasFunctions: [spec.thresholds],
    description: spec.description.replace("{n}", spec.criteria),
    minTier: 0,
    maxTier: spec.maxTier,
    expFunction: spec.exp ?? infernal,
    hidden: false,
    requires: [],
  };
}

// prettier-ignore
const SPECS: Record<"productivity" | "git" | "vscode" | "files", TemplateSpec[]> = {
  productivity: [
    {
      title: "Code Monkey", icon: "CODE_MONKEY", group: "Lines of Code",
      criteria: criteria.LINES_OF_CODE, thresholds: easy, maxTier: 10,
      description: "Write {n} lines of code", labels: [labels.LINES_OF_CODE],
    },
    ...perLanguage((language) => ({
      title: `${language} Speaker`, icon: `${language.toUpperCase()}_SPEAKER`, group: "Lines of Code",
      criteria: criteria.LINES_OF_CODE_LANGUAGE.replace("%s", language), thresholds: medium, maxTier: 15,
      description: `Write {n} lines of ${language} code`, labels: [labels.LINES_OF_CODE],
    })),
    {
      title: "Outstanding Commentator", icon: "CODE_COMMENTATOR", group: "Lines of Comments",
      criteria: criteria.LINES_OF_COMMENTS, thresholds: medium, maxTier: 15,
      description: "Write {n} lines of comments", labels: [labels.LINES_OF_COMMENTS],
    },
    {
      title: "Copy Ninja", icon: "COPY_NINJA", group: "Number of Pastes",
      criteria: criteria.NUMBER_OF_PASTES, thresholds: hard, maxTier: 15,
      description: "Paste {n} times", labels: [labels.NUMBER_OF_PASTES],
    },
    {
      title: "Shadow Clone Jutsu", icon: "SHADOW_CLONE", group: "Multi Cursor Pastes",
      criteria: criteria.MULTI_CURSOR_PASTES, thresholds: infernal, maxTier: 10,
      description: "Paste into multiple cursors at once {n} times", labels: [labels.NUMBER_OF_PASTES, labels.MULTI_CURSOR],
    },
    {
      title: "I can fix her", icon: "ERROR_FIXER", group: "Errors Fixed",
      criteria: criteria.ERRORS_FIXED, thresholds: hard, maxTier: 15,
      description: "Fix {n} errors", labels: [labels.ERRORS_FIXED],
    },
    {
      title: "Shower Avoider", icon: "SHOWER_AVOIDER", group: "time spent",
      criteria: criteria.TOTAL_TIME_SPENT, thresholds: infernal, maxTier: 13,
      description: "Spend {n} hours coding", labels: [labels.TIME],
    },
    {
      title: "Tab Hoarder", icon: "TAB_HOARDER", group: "Number of Simultaneous Tabs",
      criteria: criteria.NUMBER_OF_SIMULTANEOUS_TABS, thresholds: infernal, maxTier: 5,
      description: "Open {n} tabs simultaneously", labels: [labels.TABS],
    },
    {
      title: "Split Personality", icon: "SPLIT_PERSONALITY", group: "Number of Simultaneous Editor Groups",
      criteria: criteria.NUMBER_OF_SIMULTANEOUS_EDITOR_GROUPS, thresholds: infernal, maxTier: 5,
      description: "Open {n} editor groups simultaneously", labels: [labels.EDITOR_GROUPS],
    },
    {
      title: "Multi-tasker", icon: "MULTI_TASKER", group: "Number of Simultaneous Workspace Folders",
      criteria: criteria.NUMBER_OF_SIMULTANEOUS_WORKSPACE_FOLDERS, thresholds: infernal, maxTier: 5,
      description: "Open {n} workspace folders simultaneously", labels: [labels.WORKSPACE_FOLDERS],
    },
    {
      title: "Remote Worker", icon: "REMOTE_WORKER", group: "time spent",
      criteria: criteria.REMOTE_TIME_SPENT, thresholds: infernal, maxTier: 13,
      description: "Spend {n} hours coding remotely", labels: [labels.REMOTE],
    },
    {
      title: "Hydra Editing", icon: "MULTI_CURSOR", group: "Multi Cursor Sessions",
      criteria: criteria.MULTI_CURSOR_SESSIONS, thresholds: hard, maxTier: 10,
      description: "Start multi-cursor editing {n} times", labels: [labels.MULTI_CURSOR],
    },
    {
      title: "Night Owl", icon: "NIGHT_OWL", group: "Night Owl Sessions",
      criteria: criteria.NIGHT_OWL_SESSIONS, thresholds: infernal, maxTier: 10,
      description: "Start {n} coding sessions late at night", labels: ["fun"],
    },
    {
      title: "Early Bird", icon: "EARLY_BIRD", group: "Early Bird Sessions",
      criteria: criteria.EARLY_BIRD_SESSIONS, thresholds: infernal, maxTier: 10,
      description: "Start {n} coding sessions early in the morning", labels: ["fun"],
    },
    {
      title: "Connection Streak", icon: "CONNECTION_STREAK", group: "Connection Streak",
      criteria: criteria.CURRENT_CONNECTION_STREAK, thresholds: successor, maxTier: 999,
      description: "Connect for {n} consecutive days", labels: ["streak"],
      exp: (tier) => 1 + 2 * (tier + 1),
    },
  ],
  git: [
    {
      title: "Committer", icon: "GIT_COMMIT", group: "Commits",
      criteria: criteria.COMMITS, thresholds: hard, maxTier: 10,
      description: "Commit {n} times", labels: [labels.COMMITS],
    },
    {
      title: "Friend of the Trees", icon: "GIT_BRANCH", group: "Branches Created",
      criteria: criteria.BRANCHES_CREATED, thresholds: infernal, maxTier: 10,
      description: "Create {n} branches", labels: [labels.BRANCHES],
    },
    {
      title: "Merger", icon: "GIT_MERGE", group: "Merges and Rebases",
      criteria: criteria.MERGES_AND_REBASES, thresholds: infernal, maxTier: 10,
      description: "Merge or rebase {n} times", labels: [labels.MERGES_AND_REBASES],
    },
    {
      title: "Amender", icon: "GIT_AMEND", group: "Amends",
      criteria: criteria.AMENDS, thresholds: infernal, maxTier: 10,
      description: "Amend {n} times", labels: [labels.AMENDS],
    },
    {
      title: "Parallel Universes", icon: "GIT_WORKTREE", group: "Worktrees Created",
      criteria: criteria.WORKTREES_CREATED, thresholds: infernal, maxTier: 8,
      description: "Create {n} git worktrees", labels: [labels.WORKTREES],
    },
    {
      title: "Product Shipping", icon: "GIT_PUSH", group: "Pushes",
      criteria: criteria.PUSHES, thresholds: infernal, maxTier: 10,
      description: "Push {n} times", labels: [labels.PUSHES],
    },
  ],
  vscode: [
    {
      title: "Buying Frenzy", icon: "EXTENSION_MASTER", group: "Extensions Installed",
      criteria: criteria.EXTENSIONS_INSTALLED, thresholds: infernal, maxTier: 5,
      description: "Install {n} extensions", labels: [labels.EXTENSIONS],
    },
    {
      title: "Living Dangerously", icon: "EXTENSION_OUTDATED", group: "Extensions Outdated",
      criteria: criteria.EXTENSIONS_OUTDATED, thresholds: infernal, maxTier: 5,
      description: "Have {n} outdated extensions", labels: [labels.EXTENSIONS],
    },
    {
      title: "Pimp my Ride", icon: "PIMP_MY_RIDE", group: "Themes Installed",
      criteria: criteria.THEMES_INSTALLED, thresholds: infernal, maxTier: 5,
      description: "Install {n} themes", labels: [labels.THEMES],
    },
    {
      title: "Chameleon", icon: "CHAMELEON", group: "Theme Changed",
      criteria: criteria.THEME_CHANGED, thresholds: infernal, maxTier: 8,
      description: "Change theme {n} times", labels: [labels.THEMES],
    },
    {
      title: "Am I better than everyone ?", icon: "DEBUGGER_SESSION", group: "Debugger Sessions",
      criteria: criteria.DEBUGGER_SESSIONS, thresholds: infernal, maxTier: 10,
      description: "Start {n} debugger sessions", labels: [labels.DEBUGGER],
    },
    {
      title: "Breaking Bad", icon: "DEBUGGER_BREAKPOINT", group: "Breakpoints",
      criteria: criteria.BREAKPOINTS, thresholds: hard, maxTier: 10,
      description: "Create {n} breakpoints", labels: [labels.DEBUGGER],
    },
    {
      title: "Commander", icon: "TERMINAL_TASK", group: "tasks",
      criteria: criteria.TERMINAL_TASKS, thresholds: infernal, maxTier: 10,
      description: "Run {n} vscode tasks (terminal commands)", labels: [labels.TERMINAL],
    },
    {
      title: "Failure achiever", icon: "TERMINAL_TASK_FAIL", group: "tasks",
      criteria: criteria.FAILED_TERMINAL_TASKS, thresholds: infernal, maxTier: 10,
      description: "Run {n} failing vscode tasks or terminal command", labels: [labels.TERMINAL],
    },
    {
      title: "Works on my Machine", icon: "TERMINAL_TASK_SUCCESS", group: "tasks",
      criteria: criteria.SUCCESSFUL_TERMINAL_TASKS, thresholds: infernal, maxTier: 10,
      description: "Run {n} successful vscode tasks or terminal command", labels: [labels.TERMINAL],
    },
    {
      title: "Portal Opener", icon: "PORTAL_OPENER", group: "Terminals Opened",
      criteria: criteria.TERMINALS_OPENED, thresholds: infernal, maxTier: 10,
      description: "Open {n} terminals", labels: [labels.TERMINAL],
    },
  ],
  files: [
    {
      title: "Creator", icon: "FILE_CREATOR", group: "Files Created",
      criteria: criteria.FILES_CREATED, thresholds: medium, maxTier: 15,
      description: "Create {n} files", labels: [labels.RESOURCE_CREATED],
    },
    ...perLanguage((language) => ({
      title: `${language} Creator`, icon: `${language.toUpperCase()}_CREATOR`, group: "Files Created",
      criteria: criteria.FILES_CREATED_LANGUAGE.replace("%s", language), thresholds: hard, maxTier: 11,
      description: `Create {n} files in ${language}`, labels: [labels.RESOURCE_CREATED],
    })),
    {
      title: "Please Bro, Just One more Refactor", icon: "FILE_RENAMED", group: "Files Renamed",
      criteria: criteria.FILES_RENAMED, thresholds: infernal, maxTier: 10,
      description: "Rename or Move {n} files", labels: [labels.RESOURCE_CREATED],
    },
    {
      title: "Shaper", icon: "DIRECTORY_CREATOR", group: "Resource Created",
      criteria: criteria.DIRECTORY_CREATED, thresholds: infernal, maxTier: 10,
      description: "Create {n} directories", labels: [labels.RESOURCE_CREATED],
    },
    {
      title: "Destroyer", icon: "RESOURCE_DELETED", group: "Resource Deleted",
      criteria: criteria.RESOURCE_DELETED, thresholds: infernal, maxTier: 10,
      description: "Delete {n} files or directories", labels: [labels.RESOURCE_DELETED],
    },
  ],
};

/** Templates by category. Achievement ids follow their order. */
export const StackingTemplates = {
  productivity: SPECS.productivity.map((spec) => toTemplate(constants.category.PRODUCTIVITY, spec)),
  git: SPECS.git.map((spec) => toTemplate(constants.category.GIT, spec)),
  vscode: SPECS.vscode.map((spec) => toTemplate(constants.category.VSCODE, spec)),
  files: SPECS.files.map((spec) => toTemplate(constants.category.FILES, spec)),
};
