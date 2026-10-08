#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

if (process.platform !== "darwin") {
  console.log("Skipping macOS native resource signing on this platform.");
  process.exit(0);
}

const identity = process.env.APPLE_SIGNING_IDENTITY;
if (!identity) {
  console.log(
    "Skipping macOS native resource signing because APPLE_SIGNING_IDENTITY is not set.",
  );
  process.exit(0);
}

const roots = ["src-tauri/resources", "src-tauri/binaries"];

function collectFiles(directory) {
  if (!existsSync(directory)) {
    return [];
  }

  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? collectFiles(path) : [path];
  });
}

function isMachO(path) {
  const description = execFileSync("file", ["-b", path], {
    encoding: "utf8",
  });
  return description.includes("Mach-O");
}

const nativeFiles = roots
  .flatMap(collectFiles)
  .filter(isMachO)
  .sort((a, b) => b.split("/").length - a.split("/").length);

if (nativeFiles.length === 0) {
  throw new Error("No Mach-O resources were found to sign.");
}

for (const path of nativeFiles) {
  console.log(`Signing native macOS resource: ${path}`);
  execFileSync(
    "codesign",
    [
      "--force",
      "--options",
      "runtime",
      "--timestamp",
      "--sign",
      identity,
      path,
    ],
    { stdio: "inherit" },
  );
}

console.log(`Signed ${nativeFiles.length} native macOS resources.`);
