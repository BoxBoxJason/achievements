import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { load, stubVscode, tempDir } from "../../harness.mjs";
import { app } from "../app.mjs";

/** The files listeners over a stub where every resource is a file. */
async function listeners() {
  const vscode = stubVscode({ "ignore.files": ["-"], "ignore.directories": [] });
  vscode.workspace.fs = { stat: async () => ({ type: vscode.FileType.File }) };
  const a = await app({ files: "src/listeners/files" }, vscode);
  return { ...a, on: a.files.fileListeners };
}
const uri = (name) => ({ scheme: "file", fsPath: `/w/${name}` });

test("Files.rename_counts_once: watcher echoes are not counted", async () => {
  const a = await listeners();
  const files = [{ oldUri: uri("a"), newUri: uri("b") }];
  a.on.handleWillRenameEvent({ files });
  await a.on.handleRenameEvent({ files });
  for (let echo = 0; echo < 2; echo++) {
    await a.on.handleCreateEvent(uri("b"));
    await a.on.handleDeleteEvent(uri("a"));
  }
  assert.equal(await a.value("filesRenamedCount"), 1);
  assert.equal(await a.value("filesCreatedCount"), 0);
  assert.equal(await a.value("resourceDeletedCount"), 0);
  await a.close();
});

test("Files.other_events_counted: the old path is usable again", async () => {
  const a = await listeners();
  a.on.handleWillRenameEvent({ files: [{ oldUri: uri("a"), newUri: uri("b") }] });
  await a.on.handleCreateEvent(uri("a"));
  await a.on.handleDeleteEvent(uri("a"));
  await a.on.handleDeleteEvent(uri("b"));
  assert.equal(await a.value("filesCreatedCount"), 1);
  assert.equal(await a.value("resourceDeletedCount"), 2);
  await a.close();
});

test("Files.repeat_not_counted: a creation delivered twice counts once", async () => {
  const a = await listeners();
  await a.on.handleCreateEvent(uri("c"));
  await a.on.handleCreateEvent(uri("c"));
  await a.on.handleDeleteEvent(uri("c"));
  await a.on.handleDeleteEvent(uri("c"));
  await a.on.handleCreateEvent(uri("c"));
  assert.equal(await a.value("filesCreatedCount"), 2);
  assert.equal(await a.value("resourceDeletedCount"), 1);
  await a.close();
});

test("Files.cleared_counts_nothing: closing or deleting a file is not fixing it", async () => {
  const vscode = stubVscode();
  const file = { scheme: "file", fsPath: path.join(tempDir(), "a.ts") };
  fs.writeFileSync(file.fsPath, "");
  let errors = 0;
  let tabs = [];
  vscode.window.tabGroups = { get all() { return [{ tabs }]; } };
  vscode.languages.getDiagnostics = () => Array.from({ length: errors }, () => ({ severity: 0 }));
  const a = await app({ files: "src/listeners/files" }, vscode);
  const report = async (count, open) => {
    errors = count;
    tabs = open ? [{ input: { uri: file } }] : [];
    await a.files.fileListeners.handleDiagnosticChangedEvent({ uris: [file] });
  };
  await report(3, true);
  await report(0, false); // closed
  await report(3, true);
  await report(1, true); // two fixed
  fs.rmSync(file.fsPath);
  await report(0, true); // deleted, tab still shown
  assert.equal(await a.value("errorsFixedCount"), 2);
  await a.close();
});

test("Files.always_applied: ignore settings reload without the files listener", async () => {
  const vscode = stubVscode({ "ignore.files": ["a.ts"], "ignore.directories": [] });
  let changed;
  vscode.workspace.onDidChangeConfiguration = (listener) => void (changed = listener);
  const { files } = await load({ files: "src/listeners/files" }, vscode);
  files.watchIgnoreSettings({ subscriptions: [] });
  const file = { scheme: "file", fsPath: "/w/b.ts" };
  assert.equal(files.shouldIgnoreUri(file), false);
  vscode.settings["ignore.files"] = ["b.ts"];
  changed({ affectsConfiguration: (key) => key === "achievements.ignore.files" });
  assert.equal(files.shouldIgnoreUri(file), true);
});
