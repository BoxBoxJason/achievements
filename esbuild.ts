import * as esbuild from "esbuild";

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");
/**
 * An esbuild plugin to match and log problems during the build.
 * @type {esbuild.Plugin}
 */
const esbuildProblemMatcherPlugin: esbuild.Plugin = {
  name: "esbuild-problem-matcher",
  setup(build: esbuild.PluginBuild) {
    build.onStart(() => {
      console.log("build started");
    });
    build.onEnd((result) => {
      for (const { text, location } of result.errors) {
        console.error(`✘ [ERROR] ${text}`);
        if (location) {
          console.error(
            `    ${location.file}:${location.line}:${location.column}:`
          );
        }
      }
      console.log("build finished");
    });
  },
};

async function main() {
  // Build for webview React code
  const ctxWebview = await esbuild.context({
    entryPoints: ["src/views/index.tsx"],
    bundle: true,
    format: "iife", // Output format suitable for webviews
    minify: production,
    sourcemap: !production,
    platform: "browser",
    outfile: "dist/webview.js",
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin],
  });

  // Build for main extension
  const ctxExtension = await esbuild.context({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    format: "cjs",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    outfile: "dist/extension.js",
    external: ["vscode"],
    logLevel: "silent",
    plugins: [esbuildProblemMatcherPlugin],
  });

  if (watch) {
    await ctxWebview.watch();
    await ctxExtension.watch();
    console.log("Watching for changes...");

    const cleanup = async () => {
      try {
        await ctxWebview.dispose();
      } catch {}
      try {
        await ctxExtension.dispose();
      } catch {}
    };

    process.on("SIGINT", async () => {
      await cleanup();
      process.exit(0);
    });
    process.on("SIGTERM", async () => {
      await cleanup();
      process.exit(0);
    });
    return;
  }

  // Single builds
  await ctxWebview.rebuild();
  await ctxWebview.dispose();
  await ctxExtension.rebuild();
  await ctxExtension.dispose();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
