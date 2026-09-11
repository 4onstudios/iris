/**
 * Locates the `iris-agent` CLI entry point so it can be spawned directly with
 * `node <cli.js> --workspace <cwd> --acp` (see `IrisClient.spawn` in
 * `@4onstudios/iris-agent`). We resolve the file path ourselves instead of
 * relying on a bare `"iris-agent"` command on `PATH`, because the binary is
 * only installed as a project-local symlink under `node_modules/.bin`, which
 * is not on `PATH` for a long-running `node`/`tsx` server process (unlike npm
 * script invocations, which get `node_modules/.bin` prepended automatically).
 */
import { existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const CLI_RELATIVE_PATH = path.join(
  "node_modules",
  "@4onstudios",
  "iris-agent",
  "dist",
  "cli.js",
);

let cachedCliPath: string | undefined;

/**
 * Walks upward from a starting directory looking for
 * `node_modules/@4onstudios/iris-agent/dist/cli.js`. This handles both the
 * common case (server started with `cwd` at the repo root) and cases where
 * the server is launched from a different working directory.
 */
const findCliFromDirectory = (startDir: string): string | undefined => {
  let dir = startDir;
  for (;;) {
    const candidate = path.join(dir, CLI_RELATIVE_PATH);
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
};

export const resolveIrisAgentCliPath = (): string => {
  if (cachedCliPath) {
    return cachedCliPath;
  }

  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const fromModule = findCliFromDirectory(moduleDir);
  const fromCwd = fromModule ? undefined : findCliFromDirectory(process.cwd());
  const resolved = fromModule ?? fromCwd;

  if (!resolved) {
    throw new Error(
      "Unable to locate the iris-agent CLI (node_modules/@4onstudios/iris-agent/dist/cli.js). " +
        "Ensure @4onstudios/iris-agent is installed as a dependency.",
    );
  }

  cachedCliPath = resolved;
  return resolved;
};
