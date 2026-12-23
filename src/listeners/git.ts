/** Git listeners. */

import * as fs from "node:fs";
import * as nodePath from "node:path";
import * as vscode from "vscode";
import logger from "../utils/logger";
import { ProgressionController } from "../database/controller/progressions";
import { constants } from "../constants";
import { config } from "../config/config";

// Subset of the built-in git extension API (extensions/git/src/api/git.d.ts)

/** Mirrors the RefType enum of the git extension. */
export const enum GitRefType {
  Head = 0,
  RemoteHead = 1,
  Tag = 2,
}

export interface GitRef {
  readonly type: GitRefType;
  readonly name?: string;
  readonly commit?: string;
  readonly remote?: string;
}

export interface GitRemote {
  readonly name: string;
}

export interface GitRepositoryState {
  readonly HEAD: GitRef | undefined;
  readonly remotes?: readonly GitRemote[];
  readonly onDidChange: vscode.Event<void>;
}

export interface GitRepository {
  readonly rootUri: vscode.Uri;
  readonly state: GitRepositoryState;
  getBranches(query: { remote?: boolean }): Promise<GitRef[]>;
}

export interface GitAPI {
  readonly repositories: GitRepository[];
  readonly onDidOpenRepository: vscode.Event<GitRepository>;
  readonly onDidCloseRepository: vscode.Event<GitRepository>;
  readonly onDidPublish: vscode.Event<unknown>;
}

/** HEAD updates that progress an achievement. */
export type ReflogAction = "amend" | "commit" | "merge" | "rebase";

/**
 * How a local branch was made according to its reflog: "created" locally,
 * "checkout" of a remote branch, "renamed", "unknown" without a reflog.
 */
export type BranchOrigin = "created" | "checkout" | "renamed" | "unknown";

/** Number of HEAD updates by action. */
export type ReflogCounts = Record<ReflogAction, number>;

/** Git directories of a repository. */
export interface GitDirectories {
  /** Directory of the worktree: HEAD and its reflog. */
  gitDir: vscode.Uri;
  /** Directory shared by every worktree: the refs. */
  commonDir: vscode.Uri;
}

export namespace gitListeners {
  /** Delay between the last change of a repository and its inspection. */
  const REFRESH_DEBOUNCE_MS = 1000;

  /**
   * Reflog entries starting a rebase, `git pull` arguments included.
   *
   * @see _proofs/Proofs/Listeners/Git/Rebase.lean
   */
  const REBASE_START = /^(?:pull(?: .*?)?|rebase(?: -i)?) \(start\): /;
  // Reflog entries ending a rebase. `rebase --quit` writes none.
  const REBASE_END =
    /^(?:pull(?: .*?)?|rebase(?: -i)?) (?:\((?:finish|abort)\)|finished): /;

  /** Local branch names already seen, by common directory. Never removed. */
  const knownBranches = new Map<string, Set<string>>();

  /** Linked worktrees already counted, as `<repository key>\n<name>`. Never removed. */
  const countedWorktrees = new Set<string>();

  /** Registers the listeners. */
  export function activate(context: vscode.ExtensionContext): void {
    if (config.isListenerEnabled(constants.listeners.GIT)) {
      logger.info("Starting git events listeners");

      const gitExtension =
        vscode.extensions.getExtension("vscode.git")?.exports;
      if (!gitExtension) {
        logger.error(
          "Git extension not found, git listeners will not be created",
        );
        return;
      }

      watchRepositories(gitExtension.getAPI(1), context.subscriptions);
      logger.debug("Git listeners activated");
    } else {
      logger.info("Git listeners are disabled");
    }
  }

  /**
   * Tracks every repository of the git extension, including the ones opened later.
   *
   * @param gitAPI - The git extension API
   * @param subscriptions - Where to register the listeners
   * @param debounceMs - Delay before inspecting a changed repository
   */
  export function watchRepositories(
    gitAPI: GitAPI,
    subscriptions: vscode.Disposable[],
    debounceMs = REFRESH_DEBOUNCE_MS,
  ): void {
    const trackers = new Map<GitRepository, RepositoryTracker>();

    const trackRepository = (repository: GitRepository) => {
      if (trackers.has(repository)) {
        return;
      }
      trackers.set(repository, new RepositoryTracker(repository, debounceMs));
    };

    for (const repository of gitAPI.repositories) {
      trackRepository(repository);
    }

    gitAPI.onDidOpenRepository(trackRepository, null, subscriptions);
    gitAPI.onDidCloseRepository(
      (repository: GitRepository) => {
        trackers.get(repository)?.dispose();
        trackers.delete(repository);
      },
      null,
      subscriptions,
    );

    gitAPI.onDidPublish(handlePublish, null, subscriptions);

    subscriptions.push({
      dispose: () => {
        for (const tracker of trackers.values()) {
          tracker.dispose();
        }
        trackers.clear();
      },
    });
  }

  export async function handlePublish() {
    await ProgressionController.increaseProgression(constants.criteria.PUSHES);
  }

  /**
   * Finds the git directories of a checkout, worktree or submodule.
   *
   * @param rootUri - Repository root
   * @returns undefined when they cannot be resolved
   */
  export async function resolveGitDirectories(
    rootUri: vscode.Uri,
  ): Promise<GitDirectories | undefined> {
    if (rootUri.scheme !== "file") {
      return undefined;
    }
    const dotGit = vscode.Uri.joinPath(rootUri, ".git");
    let gitDir: vscode.Uri;
    try {
      const stat = await vscode.workspace.fs.stat(dotGit);
      if (stat.type & vscode.FileType.Directory) {
        gitDir = dotGit;
      } else {
        const content = await readText(dotGit);
        const match = /^gitdir:\s*(.+?)\s*$/m.exec(content);
        if (!match) {
          return undefined;
        }
        gitDir = resolvePath(rootUri, match[1]);
      }
    } catch {
      return undefined;
    }

    let commonDir = gitDir;
    try {
      const content = (
        await readText(vscode.Uri.joinPath(gitDir, "commondir"))
      ).trim();
      if (content) {
        commonDir = resolvePath(gitDir, content);
      }
    } catch {
      // No commondir file: both are the same
    }
    return { gitDir, commonDir };
  }

  /**
   * Tells how a branch was made from the messages of its reflog.
   *
   * @param name - Branch name
   * @param messages - Messages of the branch reflog, oldest first
   * @param remotes - Names of the repository remotes
   * @param wasKnown - Whether a branch name was seen before
   */
  export function classifyBranchReflog(
    name: string,
    messages: string[],
    remotes: readonly string[],
    wasKnown: (name: string) => boolean = () => true,
  ): BranchOrigin {
    for (const message of messages) {
      const renamed = /^Branch: (renamed|copied) refs\/heads\/(.+) to refs\/heads\/(.+)$/.exec(message);
      if (renamed && wasKnown(renamed[2])) {
        return renamed[1] === "copied" ? "created" : "renamed";
      }
    }
    const first = messages[0];
    if (first === undefined) {
      return "unknown";
    }
    // "branch: Created from HEAD", "from main", "from refs/remotes/origin/x"
    const from = /^branch: Created from (.+)$/.exec(first);
    if (from) {
      const qualified = from[1].startsWith("refs/remotes/");
      const source = qualified ? from[1].slice("refs/remotes/".length) : from[1];
      const fromNamesake =
        remotes.some((remote) => source === `${remote}/${name}`) ||
        (qualified && source.endsWith(`/${name}`));
      return fromNamesake ? "checkout" : "created";
    }
    // First commit of an orphan branch
    if (first.startsWith("commit (initial):")) {
      return "created";
    }
    // "clone: from <url>", "fetch origin x:x: storing head"
    return "checkout";
  }

  /**
   * Counts the local branches created since the last call and remembers them. The
   * first branches of a repository that had none are not counted.
   *
   * @param known - Branch names already seen, updated in place
   * @param localBranches - Current local branches
   * @param getRemoteBranches - Lists the remote branches, to tell the origin of a
   *   branch without a reflog
   * @param getOrigin - Reads how a branch was made
   *
   * @see _proofs/Proofs/Listeners/Git/CountOnce.lean
   */
  export async function collectCreatedBranches(
    known: Set<string>,
    localBranches: GitRef[],
    getRemoteBranches: () => Promise<GitRef[]>,
    getOrigin: (
      name: string,
      wasKnown: (name: string) => boolean,
    ) => Promise<BranchOrigin> = async () => "unknown",
  ): Promise<number> {
    const hadBranches = known.size > 0;
    const knownBefore = new Set(known);
    const wasKnown = (name: string) => knownBefore.has(name);
    const newBranches = localBranches.filter(
      (branch) =>
        branch.type === GitRefType.Head &&
        branch.name !== undefined &&
        !known.has(branch.name),
    );
    if (newBranches.length === 0) {
      return 0;
    }
    // Remember them before awaiting: refreshes can overlap
    for (const branch of newBranches) {
      known.add(branch.name as string);
    }
    if (!hadBranches) {
      return 0;
    }

    try {
      let remoteBranches: GitRef[] | undefined;
      let created = 0;
      for (const branch of newBranches) {
        const origin = await getOrigin(branch.name as string, wasKnown);
        if (origin === "unknown") {
          remoteBranches ??= await getRemoteBranches();
          const fromRemote = remoteBranches.some(
            (remote) =>
              remote.type === GitRefType.RemoteHead &&
              remote.commit === branch.commit &&
              remote.name === `${remote.remote}/${branch.name}`,
          );
          if (!fromRemote) {
            created++;
          }
        } else if (origin === "created") {
          created++;
        }
      }
      return created;
    } catch (error) {
      // Let the next inspection try them again
      for (const branch of newBranches) {
        known.delete(branch.name as string);
      }
      throw error;
    }
  }

  /**
   * Counts the worktrees not counted yet and remembers them.
   *
   * @param counted - Worktrees already counted, updated in place
   * @param ids - Worktrees newly seen by a tracker
   */
  export function collectCreatedWorktrees(
    counted: Set<string>,
    ids: string[],
  ): number {
    let created = 0;
    for (const id of new Set(ids)) {
      if (!counted.has(id)) {
        counted.add(id);
        created++;
      }
    }
    return created;
  }

  /** Lists the names of the linked worktrees of a repository. */
  export async function listWorktreeNames(
    commonDir: vscode.Uri,
  ): Promise<string[]> {
    const worktreesDir = nodePath.join(commonDir.fsPath, "worktrees");
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(worktreesDir, { withFileTypes: true });
    } catch {
      return []; // No linked worktree
    }
    const names: string[] = [];
    for (const entry of entries) {
      if (
        entry.isDirectory() &&
        fs.existsSync(nodePath.join(worktreesDir, entry.name, "gitdir"))
      ) {
        names.push(entry.name);
      }
    }
    return names;
  }

  /**
   * Summarizes the local branch refs of a repository in a value that changes when a
   * branch is added, removed or renamed.
   */
  export async function branchRefsFingerprint(
    commonDir: vscode.Uri,
  ): Promise<string> {
    const parts: string[] = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
      for (const entry of await fs.promises.readdir(dir, {
        withFileTypes: true,
      })) {
        if (entry.isDirectory()) {
          await walk(nodePath.join(dir, entry.name), `${prefix}${entry.name}/`);
        } else {
          parts.push(`${prefix}${entry.name}`);
        }
      }
    };
    try {
      await walk(nodePath.join(commonDir.fsPath, "refs", "heads"), "");
    } catch {
      parts.push("\0no-loose-refs");
    }
    // Packed refs and reftable storage
    for (const file of ["packed-refs", nodePath.join("reftable", "tables.list")]) {
      try {
        const { mtimeMs, size } = await fs.promises.stat(
          nodePath.join(commonDir.fsPath, file),
        );
        parts.push(`\0${file}:${mtimeMs}:${size}`);
      } catch {
        parts.push(`\0${file}:-`);
      }
    }
    return parts.sort().join("\n");
  }

  /** Lists the tracked actions of a HEAD reflog message. Pulls have none. */
  export function classifyReflogMessage(message: string): ReflogAction[] {
    if (message.startsWith("commit (amend):")) {
      return ["amend"];
    }
    // "commit: message", "commit (initial): ...", "commit:" without a message
    const commit = /^commit(?: \(([a-z-]+)\))?:(?: (.*))?$/.exec(message);
    if (commit) {
      const [, kind, subject = ""] = commit;
      switch (kind) {
        case "cherry-pick":
          return [];
        case "merge":
          // Conflicted pull: "Merge branch 'main' of github.com:me/repo"
          return /^Merge (?:branch|branches|tag) .+ of /.test(subject)
            ? []
            : ["commit", "merge"];
        case undefined:
          // Conflicted revert
          return /^Revert "/.test(subject) ? [] : ["commit"];
        default:
          return ["commit"];
      }
    }
    // "merge feature: Merge made by the 'ort' strategy."
    if (/^merge\s/.test(message)) {
      return ["merge"];
    }
    // "rebase (finish): ...", "rebase -i (finish): ...", "rebase finished: ..."
    if (/^rebase(?: -i)? (?:\(finish\)|finished): /.test(message)) {
      return ["rebase"];
    }
    return [];
  }

  /**
   * Counts the tracked actions of consecutive HEAD reflog entries. Commits made
   * during a rebase are not counted.
   *
   * @param messages - Reflog entry messages, oldest first
   * @param inRebase - Whether a rebase was in progress before them
   * @param fromPull - Whether a pull started that rebase, which is then not counted
   * @returns The counts, and the rebase in progress after them
   *
   * @see _proofs/Proofs/Listeners/Git/Reflog.lean
   */
  export function tallyReflog(
    messages: string[],
    inRebase: boolean,
    fromPull = false,
  ): { counts: ReflogCounts; inRebase: boolean; fromPull: boolean } {
    const counts: ReflogCounts = { amend: 0, commit: 0, merge: 0, rebase: 0 };
    for (const message of messages) {
      for (const action of classifyReflogMessage(message)) {
        // A pull stopped on a conflict finishes as a plain rebase
        if (
          action === "rebase" ? !fromPull : !inRebase || action === "amend"
        ) {
          counts[action]++;
        }
      }
      if (REBASE_START.test(message)) {
        inRebase = true;
        fromPull = message.startsWith("pull");
      } else if (REBASE_END.test(message)) {
        inRebase = false;
        fromPull = false;
      }
    }
    return { counts, inRebase, fromPull };
  }

  /**
   * Extracts the messages of complete reflog lines
   * (`<old> <new> <name> <<email>> <timestamp> <tz>\t<message>`).
   */
  export function parseReflogMessages(text: string): string[] {
    return text
      .split("\n")
      .filter((line) => line.includes("\t"))
      .map((line) => line.slice(line.indexOf("\t") + 1));
  }

  /**
   * Turns the state changes of a repository into progressions. Changes are
   * debounced and inspections serialized.
   */
  export class RepositoryTracker implements vscode.Disposable {
    private readonly disposables: vscode.Disposable[] = [];
    private timer: ReturnType<typeof setTimeout> | undefined;
    private queue: Promise<void> = Promise.resolve();
    private directories: Promise<GitDirectories | undefined> | undefined;
    /** Resolved common directory, shared by the worktrees. */
    private key: Promise<string> | undefined;
    /** Bytes of the HEAD reflog already processed, undefined until the baseline. */
    private reflogOffset: number | undefined;
    /** Branch refs at the last inspection, see branchRefsFingerprint. */
    private branchesFingerprint: string | undefined;
    /** Last processed line of the HEAD reflog. */
    private reflogLastLine: Buffer | undefined;
    /** Whether a rebase was in progress at the last processed entry. */
    private inRebase = false;
    /** Whether a pull started that rebase. */
    private fromPull = false;
    /** Worktrees seen by this tracker, undefined until the baseline. */
    private seenWorktrees: Set<string> | undefined;
    private watchingCommonDir = false;
    private disposed = false;

    constructor(
      private readonly repository: GitRepository,
      private readonly debounceMs = REFRESH_DEBOUNCE_MS,
    ) {
      this.disposables.push(
        repository.state.onDidChange(() => this.schedule()),
      );
      // The first inspection only records the baseline
      this.schedule();
    }

    /** Schedules an inspection. */
    private schedule(): void {
      if (this.disposed) {
        return;
      }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        void this.refresh();
      }, this.debounceMs);
    }

    /** Inspects the repository and updates the progressions, one call at a time. */
    refresh(): Promise<void> {
      this.queue = this.queue
        .then(() => this.inspect())
        .catch((error: unknown) => {
          logger.error(
            `Failed to inspect git repository ${this.repository.rootUri.fsPath}: ${String(error)}`,
          );
        });
      return this.queue;
    }

    private async inspect(): Promise<void> {
      // HEAD is unset until the first status of the git extension
      if (this.disposed || !this.repository.state.HEAD) {
        return;
      }
      this.directories ??= resolveGitDirectories(this.repository.rootUri);
      const directories = await this.directories;
      if (!directories) {
        return;
      }
      this.key ??= repositoryKey(directories.commonDir);
      const key = await this.key;
      if (this.disposed) {
        return;
      }
      this.watchCommonDir(directories);

      // One failing step must not stop the others
      const steps: [string, () => Promise<void>][] = [
        ["branches", () => this.inspectBranches(directories.commonDir, key)],
        ["reflog", () => this.inspectReflog(directories.gitDir)],
        ["worktrees", () => this.inspectWorktrees(directories.commonDir, key)],
      ];
      for (const [name, step] of steps) {
        try {
          await step();
        } catch (error) {
          logger.error(
            `Failed to inspect the ${name} of git repository ${this.repository.rootUri.fsPath}: ${String(error)}`,
          );
        }
      }
    }

    /**
     * Watches the common directory of a linked worktree, which the git extension does
     * not.
     */
    private watchCommonDir(directories: GitDirectories): void {
      if (
        this.watchingCommonDir ||
        directories.gitDir.toString() === directories.commonDir.toString()
      ) {
        return;
      }
      this.watchingCommonDir = true;
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(
          directories.commonDir,
          // The watcher often misses the gitdir file of a new worktree
          "{worktrees/*,worktrees/*/gitdir,refs/heads/**,packed-refs}",
        ),
      );
      this.disposables.push(
        watcher,
        watcher.onDidCreate(() => this.schedule()),
        watcher.onDidChange(() => this.schedule()),
        watcher.onDidDelete(() => this.schedule()),
      );
    }

    /** Counts the linked worktrees added since this tracker's first inspection. */
    private async inspectWorktrees(
      commonDir: vscode.Uri,
      key: string,
    ): Promise<void> {
      const ids = (await listWorktreeNames(commonDir)).map(
        (name) => `${key}\n${name}`,
      );

      if (!this.seenWorktrees) {
        this.seenWorktrees = new Set(ids);
        return;
      }

      const newlySeen = ids.filter((id) => !this.seenWorktrees?.has(id));
      for (const id of newlySeen) {
        this.seenWorktrees.add(id);
      }
      const created = collectCreatedWorktrees(countedWorktrees, newlySeen);
      if (created > 0) {
        await ProgressionController.increaseProgression(
          constants.criteria.WORKTREES_CREATED,
          created,
        );
      }
    }

    /** Counts the HEAD reflog entries appended since the last inspection. */
    private async inspectReflog(gitDir: vscode.Uri): Promise<void> {
      const reflogPath = nodePath.join(gitDir.fsPath, "logs", "HEAD");
      let content: Buffer;
      try {
        const { size } = await fs.promises.stat(reflogPath);
        if (size === this.reflogOffset) {
          return;
        }
        content = await fs.promises.readFile(reflogPath);
      } catch {
        // No reflog yet: count every entry once it appears
        if (this.reflogOffset === undefined) {
          this.reflogOffset = 0;
          this.inRebase = rebaseInProgress(gitDir);
        }
        return;
      }

      if (this.reflogOffset === undefined) {
        this.setReflogBaseline(content);
        this.inRebase = rebaseInProgress(gitDir);
        this.fromPull =
          this.inRebase &&
          tallyReflog(parseReflogMessages(content.toString()), false).fromPull;
        return;
      }

      let start = this.reflogOffset;
      const lastLine = this.reflogLastLine;
      if (
        lastLine &&
        !content.subarray(start - lastLine.length, start).equals(lastLine)
      ) {
        // Rewritten by `git gc`: resume after the last processed line
        const at = content.lastIndexOf(lastLine);
        if (at < 0) {
          this.setReflogBaseline(content);
          return;
        }
        start = at + lastLine.length;
      }

      const appended = content.subarray(start);
      // Keep a partial last line for the next inspection
      const end = appended.lastIndexOf(0x0a) + 1;
      this.reflogOffset = start + end;
      if (end === 0) {
        return;
      }
      this.reflogLastLine = lastLineEndingAt(content, start + end);

      const tally = tallyReflog(
        parseReflogMessages(new TextDecoder().decode(appended.subarray(0, end))),
        this.inRebase,
        this.fromPull,
      );
      // `git rebase --quit` writes no end entry
      this.inRebase = tally.inRebase && rebaseInProgress(gitDir);
      this.fromPull = tally.fromPull;
      const { counts } = tally;

      if (counts.commit > 0) {
        await ProgressionController.increaseProgression(
          constants.criteria.COMMITS,
          counts.commit,
        );
      }

      const mergesAndRebases = counts.merge + counts.rebase;
      if (mergesAndRebases > 0) {
        await ProgressionController.increaseProgression(
          constants.criteria.MERGES_AND_REBASES,
          mergesAndRebases,
        );
      }
      if (counts.amend > 0) {
        await ProgressionController.increaseProgression(
          constants.criteria.AMENDS,
          counts.amend,
        );
      }
    }

    /** Records the end of the HEAD reflog without counting anything. */
    private setReflogBaseline(content: Buffer): void {
      const end = content.lastIndexOf(0x0a) + 1;
      this.reflogOffset = end;
      this.reflogLastLine = end > 0 ? lastLineEndingAt(content, end) : undefined;
    }

    private async inspectBranches(
      commonDir: vscode.Uri,
      key: string,
    ): Promise<void> {
      const fingerprint = await branchRefsFingerprint(commonDir);
      if (fingerprint === this.branchesFingerprint) {
        return;
      }
      const localBranches = await this.repository.getBranches({
        remote: false,
      });
      const known = knownBranches.get(key);
      if (!known) {
        knownBranches.set(
          key,
          new Set(
            localBranches.flatMap((branch) =>
              branch.name ? [branch.name] : [],
            ),
          ),
        );
        this.branchesFingerprint = fingerprint;
        return;
      }

      const remotes = (this.repository.state.remotes ?? []).map(
        (remote) => remote.name,
      );
      const created = await collectCreatedBranches(
        known,
        localBranches,
        async () =>
          (await this.repository.getBranches({ remote: true })).filter(
            (branch) => branch.type === GitRefType.RemoteHead,
          ),
        async (name, wasKnown) =>
          classifyBranchReflog(
            name,
            await readBranchReflog(commonDir, name),
            remotes,
            wasKnown,
          ),
      );
      this.branchesFingerprint = fingerprint;
      if (created > 0) {
        await ProgressionController.increaseProgression(
          constants.criteria.BRANCHES_CREATED,
          created,
        );
      }
    }

    dispose(): void {
      this.disposed = true;
      clearTimeout(this.timer);
      for (const disposable of this.disposables) {
        disposable.dispose();
      }
      this.disposables.length = 0;
    }
  }

  /**
   * Resets the module state.
   *
   * @internal
   */
  export function _resetState(): void {
    knownBranches.clear();
    countedWorktrees.clear();
  }

  /** Identifies a repository by its common directory, symlinks resolved. */
  async function repositoryKey(commonDir: vscode.Uri): Promise<string> {
    try {
      return await fs.promises.realpath(commonDir.fsPath);
    } catch {
      return commonDir.fsPath;
    }
  }

  /** Reads the reflog messages of a local branch, oldest first, none without a reflog. */
  async function readBranchReflog(
    commonDir: vscode.Uri,
    name: string,
  ): Promise<string[]> {
    try {
      return parseReflogMessages(
        await fs.promises.readFile(
          nodePath.join(commonDir.fsPath, "logs", "refs", "heads", ...name.split("/")),
          "utf8",
        ),
      );
    } catch {
      return [];
    }
  }

  /** Whether a rebase is stopped in a worktree. */
  function rebaseInProgress(gitDir: vscode.Uri): boolean {
    return ["rebase-merge", "rebase-apply"].some((name) =>
      fs.existsSync(nodePath.join(gitDir.fsPath, name)),
    );
  }

  /** Copies the complete line of `content` ending (newline included) at `end`. */
  function lastLineEndingAt(content: Buffer, end: number): Buffer {
    // A negative offset would search from the end
    const start = end >= 2 ? content.lastIndexOf(0x0a, end - 2) + 1 : 0;
    return Buffer.from(content.subarray(start, end));
  }

  async function readText(uri: vscode.Uri): Promise<string> {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  }

  /** Resolves a path read from a git file against a base directory. */
  function resolvePath(base: vscode.Uri, target: string): vscode.Uri {
    const isAbsolute = target.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(target);
    return isAbsolute
      ? vscode.Uri.file(target)
      : vscode.Uri.joinPath(base, target);
  }
}
