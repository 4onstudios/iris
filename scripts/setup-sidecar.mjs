import { execFileSync } from "node:child_process";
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

// Verify the copied binary is portable (statically linked), not a Homebrew/
// package-manager build that depends on shared libs living outside this
// binary's directory (e.g. @rpath/libnode.<abi>.dylib on macOS). Such builds
// crash with a dyld/dlopen error once copied elsewhere, since Tauri bundles
// and runs this binary standalone.
function assertPortable() {
  if (process.platform === "darwin") {
    let output;
    try {
      output = execFileSync("otool", ["-L", dest], { encoding: "utf8" });
    } catch {
      return; // otool unavailable; skip check rather than block setup
    }
    const lines = output.split("\n").slice(1); // drop the "dest:" header line
    const offender = lines.find((line) =>
      /@rpath\/libnode|\/opt\/homebrew\/|\/usr\/local\/(Cellar|opt)\//.test(line),
    );
    if (offender) {
      rmSync(dest, { force: true });
      console.error("");
      console.error(
        `Error: '${nodePath}' is a Homebrew (or similarly shared-lib-linked) Node build.`,
      );
      console.error(
        "It depends on shared libraries outside the sidecar binary and will crash",
      );
      console.error("with a 'Library not loaded' dyld error once bundled by Tauri.");
      console.error("");
      console.error(
        "Install a portable, statically-linked Node.js from nodejs.org instead",
      );
      console.error(
        "(e.g. via nvm, or downloading the official binary to ~/.local), put it",
      );
      console.error("first on PATH, and re-run this script.");
      process.exit(1);
    }
  } else if (process.platform === "linux") {
    let output;
    try {
      output = execFileSync("ldd", [dest], { encoding: "utf8" });
    } catch {
      return; // ldd unavailable or binary is static (non-zero exit); skip
    }
    if (/libnode\.|not found/.test(output)) {
      rmSync(dest, { force: true });
      console.error("");
      console.error(
        `Error: '${nodePath}' depends on a shared libnode or has unresolved shared`,
      );
      console.error("libraries. It will fail once bundled standalone by Tauri.");
      console.error("");
      console.error(
        "Install a portable, statically-linked Node.js from nodejs.org instead,",
      );
      console.error("put it first on PATH, and re-run this script.");
      process.exit(1);
    }
  }
}

assertPortable();

console.log("");
console.log(`Sidecar ready: ${dest}`);
console.log(`Target triple: ${target.triple}`);
