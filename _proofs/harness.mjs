/** Bundles modules of src/ with a stubbed `vscode` and loads them in Node. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Loads source modules into one bundle, so they share their module state.
 *
 * @param {Record<string, string>} modules - Export statements by alias, as "export name" -> "src path"
 * @param {object} vscode - The `vscode` stub the bundle sees
 * @returns {Promise<any>} The exports
 */
export async function load(modules, vscode = stubVscode()) {
  const contents = Object.entries(modules)
    .map(([name, file]) => `export * as ${name} from "./${file}";`)
    .join("\n");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "proofs-"));
  const outfile = path.join(dir, "bundle.cjs");
  await esbuild.build({
    stdin: { contents, resolveDir: ROOT, loader: "ts" },
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    external: ["vscode"],
    logLevel: "error",
  });
  const require = createRequire(outfile);
  const Module = require("node:module");
  const original = Module._load;
  Module._load = function (request, ...rest) {
    return request === "vscode" ? vscode : original.call(this, request, ...rest);
  };
  try {
    return require(outfile);
  } finally {
    Module._load = original;
  }
}

/**
 * A `vscode` stub covering what the modules under test call.
 *
 * @param {Record<string, unknown>} settings - Values of the `achievements.*` settings
 */
export function stubVscode(settings = {}) {
  const messages = [];
  const event = () => ({ dispose() {} });
  const show = async (message) => void messages.push(message);
  return {
    messages,
    settings,
    env: {},
    ConfigurationTarget: { Global: 1 },
    ExtensionMode: { Production: 1, Test: 3 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    DiagnosticSeverity: { Error: 0 },
    FileType: { File: 1, Directory: 2 },
    DocumentPasteTriggerKind: { PasteAs: 1 },
    window: {
      createOutputChannel: () => ({ appendLine() {} }),
      createStatusBarItem: () => ({ show() {}, dispose() {} }),
      showInformationMessage: show,
      showWarningMessage: show,
      showErrorMessage: show,
    },
    workspace: {
      getConfiguration: () => ({
        get: (key, fallback) => (key in settings ? settings[key] : fallback),
        update: async () => {},
      }),
      onDidChangeConfiguration: event,
      onDidChangeTextDocument: event,
    },
    commands: { registerCommand: event, executeCommand: async () => {} },
    languages: { registerDocumentPasteEditProvider: event },
  };
}

/** A fresh temporary directory. */
export function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "proofs-"));
}

/** An extension context rooted in the repository, storing in `storage`. */
export function context(storage = tempDir()) {
  return {
    extensionPath: ROOT,
    extensionMode: 1,
    globalStorageUri: { fsPath: storage },
    subscriptions: [],
  };
}
