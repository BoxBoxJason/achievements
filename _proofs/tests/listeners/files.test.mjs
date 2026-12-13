import { test } from "node:test";
import assert from "node:assert/strict";
import { stubVscode } from "../../harness.mjs";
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
