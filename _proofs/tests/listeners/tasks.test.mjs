import { test } from "node:test";
import assert from "node:assert/strict";
import { context, stubVscode } from "../../harness.mjs";
import { app } from "../app.mjs";

test("Tasks.failed_means_nonzero: an unknown exit code is not a failure", async () => {
  const vscode = stubVscode();
  let end;
  vscode.window.onDidEndTerminalShellExecution = (listener) => void (end = listener);
  const a = await app({ tasks: "src/listeners/tasks" }, vscode);
  a.tasks.taskListeners.activate(context());
  await end({ exitCode: undefined });
  assert.equal(await a.value("taskCommandsCount"), 1);
  assert.equal(await a.value("failedTaskCommandsCount"), 0);
  assert.equal(await a.value("successfulTaskCommandsCount"), 0);
  await a.close();
});
