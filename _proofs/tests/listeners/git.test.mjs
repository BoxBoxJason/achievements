import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { load, tempDir } from "../../harness.mjs";

/** Rebases a conflicting commit with `git pull`, returns the tallied entries. */
async function conflictedPull(pullArguments, resolve) {
  const root = tempDir();
  const env = { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: "1", GIT_EDITOR: "true" };
  const git = (cwd, ...args) =>
    execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b", "-c", "commit.gpgsign=false", ...args], {
      cwd: path.join(root, cwd),
      env,
      stdio: "pipe",
    });
  const commit = (cwd, text) => {
    fs.writeFileSync(path.join(root, cwd, "f"), text);
    git(cwd, "add", "f");
    git(cwd, "commit", "-m", text);
  };
  git(".", "init", "-b", "main", "up");
  commit("up", "base");
  git(".", "clone", "up", "down");
  commit("up", "theirs");
  commit("down", "ours");
  assert.throws(() => git("down", "pull", "--rebase", ...pullArguments));
  fs.writeFileSync(path.join(root, "down", "f"), "merged");
  git("down", "add", "f");
  if (resolve) {
    git("down", "commit", "-m", "resolved");
  }
  git("down", "rebase", "--continue");

  const { git: module } = await load({ git: "src/listeners/git" });
  const log = fs.readFileSync(path.join(root, "down", ".git", "logs", "HEAD"), "utf8");
  // Entries from the pull on
  const messages = module.gitListeners.parseReflogMessages(log);
  const start = messages.findIndex((m) => m.startsWith("pull --rebase"));
  return module.gitListeners.tallyReflog(messages.slice(start), false).counts;
}

test("Git.every_pull_start_recognized: replayed commits are not counted", async () => {
  assert.equal((await conflictedPull(["origin", "main"], true)).commit, 0);
  assert.equal((await conflictedPull([], true)).commit, 0);
});

test("Git.pull_completion_not_counted: a conflicted pull is not a rebase", async () => {
  assert.equal((await conflictedPull([], false)).rebase, 0);
  assert.equal((await conflictedPull(["origin", "main"], true)).rebase, 0);
});
