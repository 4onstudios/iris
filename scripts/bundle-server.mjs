#!/usr/bin/env node
/**
 * Bundles server.ts + agent backend into a single CJS file for Tauri desktop distribution.
 * Uses esbuild to inline all pure-JS dependencies.
 * Native modules (sqlite3, puppeteer) are marked external — those tools
 * will gracefully error if invoked without the native dep installed.
 */
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, rmSync } from "fs";
import { spawnSync } from "child_process";

const OUTFILE = "src-tauri/resources/server-bundle.cjs";
const TAURI_NODE_MODULES_DIR = "src-tauri/resources/node_modules";
const LIBSQL_SCOPE_SOURCE = "node_modules/@libsql";
const LIBSQL_SCOPE_DEST = `${TAURI_NODE_MODULES_DIR}/@libsql`;
const RUNTIME_MODULES = ["sqlite3", "bindings", "file-uri-to-path"];
const IRIS_AGENT_SOURCE = "node_modules/@4onstudios/iris-agent";
const IRIS_AGENT_DEST = `${TAURI_NODE_MODULES_DIR}/@4onstudios/iris-agent`;
const CODEX_ACP_SOURCE = "node_modules/@agentclientprotocol/codex-acp";
const CODEX_ACP_DEST = `${TAURI_NODE_MODULES_DIR}/@agentclientprotocol/codex-acp`;
const CODEX_SOURCE = "node_modules/@openai/codex";
const CODEX_DEST = `${TAURI_NODE_MODULES_DIR}/@openai/codex`;
const SKILLS_SOURCE = "node_modules/@4onstudios/iris-agent/dist/api/core/skills";
const SKILLS_DEST = "src-tauri/resources/skills";

mkdirSync("src-tauri/resources", { recursive: true });

const buildConfig = {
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
    "process.env.TAURI_BUNDLED": '"1"',
  },
  logLevel: "info",
};

function isEsbuildPlatformMismatchError(err) {
  const message = err instanceof Error ? err.message : String(err ?? "");
  return (
    message.includes("You installed esbuild for another platform") &&
    message.includes("@esbuild/")
  );
}

function rebuildEsbuildForCurrentRuntime() {
  // npm_execpath is provided when this script runs via npm/yarn/pnpm scripts.
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath) {
    const result = spawnSync(
      process.execPath,
      [npmExecPath, "rebuild", "esbuild"],
      {
        stdio: "inherit",
      },
    );
    return result.status === 0;
  }

  const result = spawnSync("npm", ["rebuild", "esbuild"], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  return result.status === 0;
}

async function runBuildWithRecovery() {
  try {
    await build(buildConfig);
    return;
  } catch (err) {
    if (!isEsbuildPlatformMismatchError(err)) {
      throw err;
    }

    console.warn(
      "\n⚠️  Detected esbuild platform mismatch. Rebuilding esbuild for this Node runtime...\n",
    );
    const rebuildOk = rebuildEsbuildForCurrentRuntime();
    if (!rebuildOk) {
      throw err;
    }

    await build(buildConfig);
  }
}

function copyRuntimeModule(moduleName) {
  const source = `node_modules/${moduleName}`;
  const dest = `${TAURI_NODE_MODULES_DIR}/${moduleName}`;

  rmSync(dest, { recursive: true, force: true });
  if (!existsSync(source)) {
    throw new Error(`Required runtime module is missing: ${source}`);
  }

  mkdirSync(TAURI_NODE_MODULES_DIR, { recursive: true });
  cpSync(source, dest, { recursive: true });
}

try {
  await runBuildWithRecovery();

  // Ship the libsql runtime packages alongside the bundled server. The
  // generated bundle still contains a dynamic require('@libsql/<target>')
  // inside libsql's native loader, so the platform package must exist in the
  // packaged app's resource directory.
  rmSync(LIBSQL_SCOPE_DEST, { recursive: true, force: true });
  if (existsSync(LIBSQL_SCOPE_SOURCE)) {
    mkdirSync(TAURI_NODE_MODULES_DIR, { recursive: true });
    cpSync(LIBSQL_SCOPE_SOURCE, LIBSQL_SCOPE_DEST, { recursive: true });
  }

  // Ship native runtime modules that remain external in the server bundle.
  // sqlite3 resolves through bindings -> file-uri-to-path at runtime.
  for (const moduleName of RUNTIME_MODULES) {
    copyRuntimeModule(moduleName);
  }

  // Ship @4onstudios/iris-agent into resources so the ACP runner can resolve
  // node_modules/@4onstudios/iris-agent/dist/cli.js in packaged desktop builds.
  // Bundle the CLI so all runtime dependencies (yargs, Mastra, ACP SDK, etc.)
  // are inlined and do not fail with MODULE_NOT_FOUND in a clean desktop app.
  rmSync(IRIS_AGENT_DEST, { recursive: true, force: true });
  if (existsSync(IRIS_AGENT_SOURCE)) {
    mkdirSync(`${TAURI_NODE_MODULES_DIR}/@4onstudios`, { recursive: true });
    cpSync(IRIS_AGENT_SOURCE, IRIS_AGENT_DEST, { recursive: true });

    const cliSource = existsSync("src/agent/acp.ts")
      ? "src/agent/acp.ts"
      : `${IRIS_AGENT_SOURCE}/dist/cli.js`;
    const cliDest = `${IRIS_AGENT_DEST}/dist/cli.js`;
    if (existsSync(cliSource)) {
      await build({
        entryPoints: [cliSource],
        bundle: true,
        platform: "node",
        target: "node18",
        outfile: cliDest,
        format: "esm",
        allowOverwrite: true,
        external: [
          "sqlite3",
          "better-sqlite3",
          "puppeteer",
          "pyright",
          "typescript-language-server",
        ],
        banner: {
          js: 'import * as __nodeModule from "node:module"; const require = __nodeModule.createRequire(import.meta.url);',
        },
      });
    }
  }

  // The Codex ACP adapter is a separate stdio process. Include its bundled
  // entrypoint, Codex launcher, and the installed platform-specific binary.
  for (const [source, dest] of [
    [CODEX_ACP_SOURCE, CODEX_ACP_DEST],
    [CODEX_SOURCE, CODEX_DEST],
  ]) {
    rmSync(dest, { recursive: true, force: true });
    if (!existsSync(source)) {
      throw new Error(`Required Codex runtime module is missing: ${source}`);
    }
    mkdirSync(dest.substring(0, dest.lastIndexOf("/")), { recursive: true });
    cpSync(source, dest, { recursive: true });
  }

  const platformPackage = `codex-${process.platform}-${process.arch}`;
  const platformSource = `node_modules/@openai/${platformPackage}`;
  const platformDest = `${TAURI_NODE_MODULES_DIR}/@openai/${platformPackage}`;
  rmSync(platformDest, { recursive: true, force: true });
  if (!existsSync(platformSource)) {
    throw new Error(`Required Codex platform binary is missing: ${platformSource}`);
  }
  cpSync(platformSource, platformDest, { recursive: true });

  // Ship bundled skill definitions so desktop sidecar can populate
  // /api/agent/skills and inject enabled skill prompts.
  rmSync(SKILLS_DEST, { recursive: true, force: true });
  mkdirSync(SKILLS_DEST, { recursive: true });
  if (existsSync(SKILLS_SOURCE)) {
    cpSync(SKILLS_SOURCE, SKILLS_DEST, { recursive: true });
  }

  console.log(`\n✅  Server bundled → ${OUTFILE}\n`);
} catch (err) {
  console.error("❌  Bundle failed:", err);
  process.exit(1);
}
