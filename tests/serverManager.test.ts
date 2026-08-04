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

const sha256For = async (filePath: string): Promise<string> => {
  const { createHash } = await import("crypto");
  const content = await fs.readFile(filePath);
  return createHash("sha256").update(content).digest("hex");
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

      expect(launchSpec).toBeTruthy();
      expect(launchSpec).toMatchObject({
        serverId: "typescript-language-server",
        languageId: "typescript",
        version: "4.4.0",
        source: "workspace",
        signatureVerified: true,
        command: binaryPath,
        args: ["--stdio"],
        cwd: workspaceRoot,
      });
      expect(launchSpec?.sha256).toMatch(/^[a-f0-9]{64}$/);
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

      expect(launchSpec).toBeTruthy();
      expect(launchSpec).toMatchObject({
        serverId: "pyright",
        languageId: "python",
        version: "1.1.405",
        source: "workspace",
        signatureVerified: true,
        command: binaryPath,
        args: ["--stdio"],
        cwd: workspaceRoot,
      });
      expect(launchSpec?.sha256).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      await fs.rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("fails closed in bundled desktop mode when workspace pyright-langserver is missing", async () => {
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-server-manager-"));
    const serverManager = new ServerManager();

    try {
      process.env.TAURI_BUNDLED = "1";
      serverManager.setWorkspaceRoot(workspaceRoot);

      await expect(serverManager.resolveLaunchSpec("python")).rejects.toThrow(
        "Missing workspace dependency 'pyright-langserver'",
      );
    } finally {
      delete process.env.TAURI_BUNDLED;
      await fs.rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("resolves system server only when checksum is approved", async () => {
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-server-manager-"));
    const serverManager = new ServerManager();

    try {
      const binaryPath = path.join(workspaceRoot, "bin", "gopls");
      await createExecutableFile(binaryPath);
      const approvedSha = await sha256For(binaryPath);

      process.env.IRIS_LSP_SYSTEM_SERVER_OVERRIDE_JSON = JSON.stringify({
        gopls: binaryPath,
      });
      process.env.IRIS_LSP_APPROVED_SHA256_JSON = JSON.stringify({
        gopls: approvedSha,
      });

      serverManager.setWorkspaceRoot(workspaceRoot);

      const launchSpec = await serverManager.resolveLaunchSpec("go");

      expect(launchSpec).toBeTruthy();
      expect(launchSpec).toMatchObject({
        serverId: "gopls",
        languageId: "go",
        source: "approved-registry",
        signatureVerified: true,
        command: binaryPath,
        sha256: approvedSha,
      });
    } finally {
      delete process.env.IRIS_LSP_SYSTEM_SERVER_OVERRIDE_JSON;
      delete process.env.IRIS_LSP_APPROVED_SHA256_JSON;
      await fs.rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("fails closed when system server checksum is not approved", async () => {
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-server-manager-"));
    const serverManager = new ServerManager();

    try {
      const binaryPath = path.join(workspaceRoot, "bin", "gopls");
      await createExecutableFile(binaryPath);

      process.env.IRIS_LSP_SYSTEM_SERVER_OVERRIDE_JSON = JSON.stringify({
        gopls: binaryPath,
      });
      process.env.IRIS_LSP_APPROVED_SHA256_JSON = JSON.stringify({
        gopls: "deadbeef",
      });

      serverManager.setWorkspaceRoot(workspaceRoot);

      await expect(serverManager.resolveLaunchSpec("go")).rejects.toThrow(
        "Checksum verification failed for gopls",
      );
    } finally {
      delete process.env.IRIS_LSP_SYSTEM_SERVER_OVERRIDE_JSON;
      delete process.env.IRIS_LSP_APPROVED_SHA256_JSON;
      await fs.rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("resolves gdscript when godot checksum is approved", async () => {
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-server-manager-"));
    const serverManager = new ServerManager();

    try {
      const binaryPath = path.join(workspaceRoot, "bin", "godot");
      await createExecutableFile(binaryPath);
      const approvedSha = await sha256For(binaryPath);

      process.env.IRIS_LSP_SYSTEM_SERVER_OVERRIDE_JSON = JSON.stringify({
        godot: binaryPath,
      });
      process.env.IRIS_LSP_APPROVED_SHA256_JSON = JSON.stringify({
        godot: approvedSha,
      });

      serverManager.setWorkspaceRoot(workspaceRoot);

      const launchSpec = await serverManager.resolveLaunchSpec("gdscript");

      expect(launchSpec).toBeTruthy();
      expect(launchSpec).toMatchObject({
        serverId: "godot",
        languageId: "gdscript",
        source: "approved-registry",
        signatureVerified: true,
        command: binaryPath,
        args: ["--headless", "--lsp"],
        sha256: approvedSha,
      });
    } finally {
      delete process.env.IRIS_LSP_SYSTEM_SERVER_OVERRIDE_JSON;
      delete process.env.IRIS_LSP_APPROVED_SHA256_JSON;
      await fs.rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("fails closed when gdscript checksum is not approved", async () => {
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-server-manager-"));
    const serverManager = new ServerManager();

    try {
      const binaryPath = path.join(workspaceRoot, "bin", "godot");
      await createExecutableFile(binaryPath);

      process.env.IRIS_LSP_SYSTEM_SERVER_OVERRIDE_JSON = JSON.stringify({
        godot: binaryPath,
      });
      process.env.IRIS_LSP_APPROVED_SHA256_JSON = JSON.stringify({
        godot: "deadbeef",
      });

      serverManager.setWorkspaceRoot(workspaceRoot);

      await expect(serverManager.resolveLaunchSpec("gdscript")).rejects.toThrow(
        "Checksum verification failed for godot",
      );
    } finally {
      delete process.env.IRIS_LSP_SYSTEM_SERVER_OVERRIDE_JSON;
      delete process.env.IRIS_LSP_APPROVED_SHA256_JSON;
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