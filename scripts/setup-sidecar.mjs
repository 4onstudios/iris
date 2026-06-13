import { chmodSync, copyFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");

const triples = {
  "darwin:x64": { triple: "x86_64-apple-darwin", ext: "" },
  "darwin:arm64": { triple: "aarch64-apple-darwin", ext: "" },
  "linux:x64": { triple: "x86_64-unknown-linux-gnu", ext: "" },
  "linux:arm64": { triple: "aarch64-unknown-linux-gnu", ext: "" },
  "win32:x64": { triple: "x86_64-pc-windows-msvc", ext: ".exe" },
  "win32:arm64": { triple: "aarch64-pc-windows-msvc", ext: ".exe" },
};

const target = triples[`${process.platform}:${process.arch}`];

if (!target) {
  console.error(`Unsupported platform: ${process.platform} ${process.arch}`);
  process.exit(1);
}

const bindir = join(rootDir, "src-tauri", "binaries");
const dest = join(bindir, `node-${target.triple}${target.ext}`);
const nodePath = process.execPath;

mkdirSync(bindir, { recursive: true });
rmSync(dest, { force: true });
copyFileSync(nodePath, dest);
chmodSync(dest, 0o755);

console.log("Copying node binary for Tauri sidecar...");
console.log(`  From: ${nodePath}`);
console.log(`  To:   ${dest}`);
console.log("");
console.log(`Sidecar ready: ${dest}`);
console.log(`Target triple: ${target.triple}`);
