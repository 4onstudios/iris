import fs from "fs/promises";
import os from "os";
import path from "path";
import { ExtensionManager } from "../src/library/extensionManager";
import { ServerManager } from "../src/library/lsp/serverManager";

const createExecutableFile = async (filePath: string): Promise<void> => {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, "#!/usr/bin/env node\n", "utf8");
  await fs.chmod(filePath, 0o755);
};

describe("ServerManager", () => {
  it("prefers the workspace typescript-language-server binary when present", async () => {
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-server-manager-"));
    const serverManager = new ServerManager();

    try {
      const binaryPath = path.join(
        workspaceRoot,
        "node_modules",
        ".bin",
        "typescript-language-server",
      );
      await createExecutableFile(binaryPath);

      serverManager.setWorkspaceRoot(workspaceRoot);

      const launchSpec = await serverManager.resolveLaunchSpec("typescript");

      expect(launchSpec).toEqual({
        command: binaryPath,
        args: ["--stdio"],
        cwd: workspaceRoot,
      });
    } finally {
      await fs.rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("prefers the workspace pyright-langserver binary when present", async () => {
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-server-manager-"));
    const serverManager = new ServerManager();

    try {
      const binaryPath = path.join(
        workspaceRoot,
        "node_modules",
        ".bin",
        "pyright-langserver",
      );
      await createExecutableFile(binaryPath);

      serverManager.setWorkspaceRoot(workspaceRoot);

      const launchSpec = await serverManager.resolveLaunchSpec("python");

      expect(launchSpec).toEqual({
        command: binaryPath,
        args: ["--stdio"],
        cwd: workspaceRoot,
      });
    } finally {
      await fs.rm(workspaceRoot, { recursive: true, force: true });
    }
  });
});

describe("ExtensionManager", () => {
  it("tracks Copilot language server enablement", () => {
    const extensionManager = new ExtensionManager();

    expect(extensionManager.isCopilotLanguageServerEnabled()).toBe(false);

    extensionManager.setCopilotLanguageServerEnabled(true);

    expect(extensionManager.isCopilotLanguageServerEnabled()).toBe(true);
  });
});