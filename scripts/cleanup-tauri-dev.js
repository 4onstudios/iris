#!/usr/bin/env node
import { exec } from "child_process";
import { promisify } from "util";
import os from "os";

const execAsync = promisify(exec);
const patterns = [
  "node .*tauri dev",
  "target/debug/app",
  "webpack serve --config ./webpack.config.ts",
  "server-bundle.cjs",
];

const isWindows = os.platform() === "win32";

async function execSafe(command) {
  try {
    return await execAsync(command);
  } catch {
    return { stdout: "", stderr: "" };
  }
}

async function getUnixPids(pattern) {
  const { stdout } = await execSafe(`pgrep -f "${pattern}"`);
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(Number);
}

async function getWindowsPids(pattern) {
  const escaped = pattern.replace(/'/g, "''");
  const psCommand = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -match '${escaped}' } | Select-Object -ExpandProperty ProcessId`;
  const { stdout } = await execSafe(`powershell.exe -NoProfile -Command "${psCommand}"`);
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\d+$/.test(line))
    .map(Number);
}

async function getPidsForPattern(pattern) {
  return isWindows ? getWindowsPids(pattern) : getUnixPids(pattern);
}

async function killPid(pid) {
  try {
    process.kill(pid);
    return true;
  } catch {
    try {
      if (isWindows) {
        await execAsync(`taskkill /PID ${pid} /T /F`);
      } else {
        await execAsync(`kill ${pid}`);
      }
      return true;
    } catch {
      return false;
    }
  }
}

function isProtectedPid(pid) {
  return pid === process.pid || pid === process.ppid;
}

async function main() {
  for (const pattern of patterns) {
    const pids = await getPidsForPattern(pattern);
    const safePids = pids.filter((pid) => !isProtectedPid(pid));

    if (safePids.length > 0) {
      console.log(`[cleanup] stopping processes matching: ${pattern}`);
      await Promise.all(safePids.map((pid) => killPid(pid)));
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 1000));
  console.log("[cleanup] done");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
