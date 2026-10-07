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
const cargoTomlPath = path.join(repoRoot, "src-tauri", "Cargo.toml");

const readJson = async (filePath) =>
  JSON.parse(await fs.readFile(filePath, "utf8"));

const writeJson = async (filePath, value) => {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
};

const normalizeVersion = (value) => value.trim();

const syncCargoTomlVersion = async (version) => {
  const cargoToml = await fs.readFile(cargoTomlPath, "utf8");
  const lines = cargoToml.split(/\r?\n/);

  let inPackageSection = false;
  let foundPackageSection = false;
  let foundVersionLine = false;
  let changed = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (/^\[[^\]]+\]$/.test(trimmed)) {
      if (trimmed === "[package]") {
        foundPackageSection = true;
      }
      inPackageSection = trimmed === "[package]";
      continue;
    }

    if (!inPackageSection) {
      continue;
    }

    const match = line.match(/^(\s*version\s*=\s*")([^"]+)("\s*)$/);
    if (match) {
      foundVersionLine = true;
      if (match[2] !== version) {
        lines[i] = `${match[1]}${version}${match[3]}`;
        changed = true;
      }
      break;
    }
  }

  if (!foundPackageSection) {
    throw new Error("Could not find [package] section in src-tauri/Cargo.toml");
  }

  if (!foundVersionLine) {
    throw new Error(
      "Could not find version entry in [package] section of src-tauri/Cargo.toml",
    );
  }

  if (changed) {
    // `lines` came from splitting on newlines, so joining restores the
    // original trailing newline; appending another one would add a blank
    // line on every release.
    await fs.writeFile(cargoTomlPath, lines.join("\n"), "utf8");
  }
};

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

  await syncCargoTomlVersion(version);

  process.stdout.write(`${version}\n`);
};

main().catch((error) => {
  console.error(
    "[sync-version]",
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
