#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

const versionFilePath = path.join(repoRoot, "VERSION");
const packageJsonPath = path.join(repoRoot, "package.json");
const packageLockPath = path.join(repoRoot, "package-lock.json");
const tauriConfigPath = path.join(repoRoot, "src-tauri", "tauri.conf.json");

const readJson = async (filePath) =>
  JSON.parse(await fs.readFile(filePath, "utf8"));

const writeJson = async (filePath, value) => {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
};

const normalizeVersion = (value) => value.trim();

const main = async () => {
  const version = normalizeVersion(await fs.readFile(versionFilePath, "utf8"));
  if (!version) {
    throw new Error("VERSION file is empty");
  }

  const packageJson = await readJson(packageJsonPath);
  if (packageJson.version !== version) {
    packageJson.version = version;
    await writeJson(packageJsonPath, packageJson);
  }

  try {
    const packageLock = await readJson(packageLockPath);
    let packageLockChanged = false;
    const rootPackageEntry = packageLock.packages?.[""];
    if (packageLock.version !== version) {
      packageLock.version = version;
      packageLockChanged = true;
    }
    if (rootPackageEntry && rootPackageEntry.version !== version) {
      rootPackageEntry.version = version;
      packageLockChanged = true;
    }
    if (packageLockChanged) {
      await writeJson(packageLockPath, packageLock);
    }
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      // package-lock.json is optional in some environments.
    } else {
      throw error;
    }
  }

  const tauriConfig = await readJson(tauriConfigPath);
  if (tauriConfig.version !== version) {
    tauriConfig.version = version;
    await writeJson(tauriConfigPath, tauriConfig);
  }

  process.stdout.write(`${version}\n`);
};

main().catch((error) => {
  console.error(
    "[sync-version]",
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
