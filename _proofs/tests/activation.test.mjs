import { test } from "node:test";
import assert from "node:assert/strict";
import { context, load, stubVscode } from "../harness.mjs";
import { settle } from "./app.mjs";

test("Activation.warns_only_if_locked: disabling shows no lock warning", async () => {
  const vscode = stubVscode({ enabled: false, username: "tester" });
  const { extension } = await load({ extension: "src/extension" }, vscode);
  await extension.activate({ ...context(), extensionMode: vscode.ExtensionMode.Test });
  await settle();
  assert.deepEqual(vscode.messages.filter((m) => m.includes("another VS Code instance")), []);
});
