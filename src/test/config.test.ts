import * as assert from "node:assert";
import * as path from "node:path";
import * as vscode from "vscode";
import { config } from "../config/config";

suite("Config Test Suite", () => {
  test("getConfig should leave an unusable log directory setting alone", async () => {
    const settings = () => vscode.workspace.getConfiguration("achievements");
    const original = settings().inspect<string>("logDirectory")?.globalValue;
    const target = vscode.ConfigurationTarget.Global;
    try {
      for (const value of ["", "not/absolute"]) {
        await settings().update("logDirectory", value, target);
        assert.ok(path.isAbsolute(config.getConfig().logDirectory));
        await new Promise((resolve) => setTimeout(resolve, 200));
        assert.strictEqual(settings().get("logDirectory"), value);
      }
    } finally {
      await settings().update("logDirectory", original, target);
    }
  });
});
