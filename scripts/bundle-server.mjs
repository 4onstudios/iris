#!/usr/bin/env node
/**
 * Bundles server.ts + agent backend into a single CJS file for Tauri desktop distribution.
 * Uses esbuild to inline all pure-JS dependencies.
 * Native modules (sqlite3, puppeteer) are marked external — those tools
 * will gracefully error if invoked without the native dep installed.
 */
import { build } from "esbuild";
import { mkdirSync } from "fs";

const OUTFILE = "src-tauri/resources/server-bundle.cjs";

mkdirSync("src-tauri/resources", { recursive: true });

try {
  await build({
    entryPoints: ["server.ts"],
    bundle: true,
    platform: "node",
    target: "node18",
    outfile: OUTFILE,
    format: "cjs",
    minify: true,
    sourcemap: false,
    // Native addons / large CLI tools that can't be inlined
    external: [
      "sqlite3",
      "better-sqlite3",
      "puppeteer",
      // Spawned as child processes, not require()'d at bundle time
      "pyright",
      "typescript-language-server",
    ],
    // Polyfill import.meta.url for CJS output
    banner: {
      js: 'var import_meta_url = typeof __filename !== "undefined" ? require("url").pathToFileURL(__filename).href : undefined;',
    },
    define: {
      "import.meta.url": "import_meta_url",
      "process.env.TAURI_BUNDLED": '"true"',
    },
    logLevel: "info",
  });

  console.log(`\n✅  Server bundled → ${OUTFILE}\n`);
} catch (err) {
  console.error("❌  Bundle failed:", err);
  process.exit(1);
}
