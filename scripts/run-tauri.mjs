#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const syncVersion = () => {
  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, "sync-version.mjs")],
    {
      stdio: "inherit",
    },
  );

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
};

syncVersion();

function runPackageManager(args) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath) {
    return spawnSync(process.execPath, [npmExecPath, ...args], {
      stdio: "inherit",
    });
  }

  return spawnSync("npm", args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
}

function isNativeBindingMissing(error) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    message.includes("Cannot find native binding") ||
    (message.includes("@tauri-apps/cli-") &&
      message.includes("MODULE_NOT_FOUND"))
  );
}

function tauriBindingCandidates() {
  if (process.platform === "darwin") {
    return process.arch === "x64"
      ? ["@tauri-apps/cli-darwin-universal", "@tauri-apps/cli-darwin-x64"]
      : ["@tauri-apps/cli-darwin-universal", "@tauri-apps/cli-darwin-arm64"];
  }

  if (process.platform === "win32") {
    if (process.arch === "x64") return ["@tauri-apps/cli-win32-x64-msvc"];
    if (process.arch === "arm64") return ["@tauri-apps/cli-win32-arm64-msvc"];
    if (process.arch === "ia32") return ["@tauri-apps/cli-win32-ia32-msvc"];
  }

  if (process.platform === "linux") {
    if (process.arch === "x64") {
      return [
        "@tauri-apps/cli-linux-x64-gnu",
        "@tauri-apps/cli-linux-x64-musl",
      ];
    }
    if (process.arch === "arm64") {
      return [
        "@tauri-apps/cli-linux-arm64-gnu",
        "@tauri-apps/cli-linux-arm64-musl",
      ];
    }
    if (process.arch === "arm") {
      return [
        "@tauri-apps/cli-linux-arm-gnueabihf",
        "@tauri-apps/cli-linux-arm-musleabihf",
      ];
    }
  }

  return [];
}

function loadTauriPackage() {
  try {
    require("@tauri-apps/cli");
    return null;
  } catch (error) {
    return error;
  }
}

function repairTauriBindingIfNeeded(error) {
  if (!isNativeBindingMissing(error)) {
    return false;
  }

  console.warn(
    "\n⚠️  Detected missing Tauri native binding. Attempting recovery...\n",
  );

  const rebuild = runPackageManager(["rebuild", "@tauri-apps/cli"]);
  if (rebuild.status === 0) {
    const afterRebuildError = loadTauriPackage();
    if (!afterRebuildError) {
      return true;
    }
  }

  const version = require("@tauri-apps/cli/package.json").version;
  for (const pkg of tauriBindingCandidates()) {
    const install = runPackageManager([
      "install",
      "--no-save",
      "--no-package-lock",
      `${pkg}@${version}`,
    ]);

    if (install.status !== 0) {
      continue;
    }

    const afterInstallError = loadTauriPackage();
    if (!afterInstallError) {
      return true;
    }
  }

  return false;
}

let loadError = loadTauriPackage();
if (loadError) {
  const repaired = repairTauriBindingIfNeeded(loadError);
  if (!repaired) {
    console.error("❌  Tauri CLI bootstrap failed:", loadError);
    process.exit(1);
  }

  loadError = loadTauriPackage();
  if (loadError) {
    console.error("❌  Tauri CLI bootstrap failed after recovery:", loadError);
    process.exit(1);
  }
}

// Force the Tauri CLI's beforeDevCommand/beforeBuildCommand shell to resolve the
// same Node binary running this script, so a stale/older `node` earlier on PATH
// (e.g. /usr/local/bin/node) can't be picked up and break ESM import attributes.
const pathKey = process.platform === "win32"
  ? Object.keys(process.env).find((key) => key.toLowerCase() === "path") || "Path"
  : "PATH";
const pathSeparator = process.platform === "win32" ? ";" : ":";
const nodeDir = path.dirname(process.execPath);
const tauriEnv = {
  ...process.env,
  [pathKey]: [nodeDir, process.env[pathKey]].filter(Boolean).join(pathSeparator),
};

const tauriEntry = require.resolve("@tauri-apps/cli/tauri.js");
const result = spawnSync(
  process.execPath,
  [tauriEntry, ...process.argv.slice(2)],
  {
    stdio: "inherit",
    env: tauriEnv,
  },
);

if (typeof result.status === "number") {
  process.exit(result.status);
}

process.exit(1);
