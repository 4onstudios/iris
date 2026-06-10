import { existsSync } from "fs";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { gunzipSync } from "zlib";
import { extensionManager } from "../extensionManager";

const execFileAsync = promisify(execFile);

export type ServerLaunchSpec = {
  command: string;
  args: string[];
  cwd?: string;
};

type GitHubReleaseAsset = {
  name: string;
  browser_download_url: string;
};

type GitHubRelease = {
  tag_name: string;
  assets: GitHubReleaseAsset[];
};

const getHomeCacheRoot = (): string => path.join(os.homedir(), ".iris", "language-servers");

const ensureDirectory = async (dirPath: string): Promise<void> => {
  await fs.mkdir(dirPath, { recursive: true });
};

const findExecutable = async (
  rootDir: string,
  executableName: string,
): Promise<string | null> => {
  const stack: string[] = [rootDir];

  while (stack.length > 0) {
    const currentDir = stack.pop();
    if (!currentDir) {
      continue;
    }

    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        stack.push(entryPath);
        continue;
      }

      if (entry.isFile() && entry.name === executableName) {
        await fs.chmod(entryPath, 0o755).catch(() => undefined);
        return entryPath;
      }
    }
  }

  return null;
};

const downloadFile = async (url: string, destinationPath: string): Promise<void> => {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "iris-language-server-manager",
      Accept: "application/octet-stream",
    },
  });

  if (!response.ok || !response.body) {
    throw new Error(`Download failed with HTTP ${response.status}`);
  }

  const fileBuffer = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(destinationPath, fileBuffer);
};

const extractZipArchive = async (archivePath: string, destinationDir: string): Promise<void> => {
  if (process.platform === "win32") {
    await execFileAsync("powershell", [
      "-NoProfile",
      "-Command",
      `Expand-Archive -Path '${archivePath.replace(/'/g, "''")}' -DestinationPath '${destinationDir.replace(/'/g, "''")}' -Force`,
    ]);
    return;
  }

  try {
    await execFileAsync("unzip", ["-q", archivePath, "-d", destinationDir]);
  } catch {
    await execFileAsync("tar", ["-xf", archivePath, "-C", destinationDir]);
  }
};

const normalizePlatformLabel = (): "mac" | "linux" | "windows" => {
  switch (process.platform) {
    case "darwin":
      return "mac";
    case "linux":
      return "linux";
    case "win32":
      return "windows";
    default:
      throw new Error(`Unsupported platform: ${process.platform}`);
  }
};

const normalizeRustArch = (): "aarch64" | "x86_64" | "i686" => {
  switch (process.arch) {
    case "arm64":
      return "aarch64";
    case "x64":
      return "x86_64";
    case "ia32":
      return "i686";
    default:
      throw new Error(`Unsupported architecture: ${process.arch}`);
  }
};

export class ServerManager {
  private workspaceRoot: string | null = null;
  private serverCacheRoot: string;
  private downloadPromises = new Map<string, Promise<string>>();

  constructor() {
    this.serverCacheRoot = getHomeCacheRoot();
  }

  setWorkspaceRoot(rootPath: string | null): void {
    this.workspaceRoot = rootPath;

    if (extensionManager.isCopilotLanguageServerEnabled()) {
      void this.ensureOptionalServers();
    }
  }

  async resolveLaunchSpec(languageId: string): Promise<ServerLaunchSpec | null> {
    switch (languageId) {
      case "typescript":
      case "typescriptreact":
      case "javascript":
      case "javascriptreact":
        return this.resolveNodeLanguageServer("typescript-language-server", ["--stdio"]);

      case "python":
        return this.resolvePyrightServer();

      case "cpp":
      case "c":
      case "objc":
      case "objcpp":
        return this.resolveClangdServer();

      case "rust":
        return this.resolveRustAnalyzerServer();

      default:
        return null;
    }
  }

  async ensureOptionalServers(): Promise<void> {
    if (!extensionManager.isCopilotLanguageServerEnabled()) {
      return;
    }

    try {
      await this.resolveCopilotLanguageServer();
    } catch (error) {
      console.warn("Failed to prepare Copilot language server:", error);
    }
  }

  private getWorkspaceRoot(): string {
    return this.workspaceRoot || process.cwd();
  }

  private getLocalBinaryPath(binaryName: string): string {
    const binDir = path.join(this.getWorkspaceRoot(), "node_modules", ".bin");

    if (process.platform === "win32") {
      for (const ext of [".cmd", ".exe", ""]) {
        const candidate = path.join(binDir, `${binaryName}${ext}`);
        if (existsSync(candidate)) {
          return candidate;
        }
      }

      return path.join(binDir, `${binaryName}.cmd`);
    }

    return path.join(binDir, binaryName);
  }

  private async resolveNodeLanguageServer(
    binaryName: string,
    args: string[],
    packageName = binaryName,
  ): Promise<ServerLaunchSpec> {
    const localBinaryPath = this.getLocalBinaryPath(binaryName);

    if (existsSync(localBinaryPath)) {
      return {
        command: localBinaryPath,
        args,
        cwd: this.getWorkspaceRoot(),
      };
    }

    return {
      command: "npx",
      args: ["-y", packageName, ...args],
      cwd: this.getWorkspaceRoot(),
    };
  }

  private async resolvePyrightServer(): Promise<ServerLaunchSpec> {
    const localBinaryPath = this.getLocalBinaryPath("pyright-langserver");

    if (existsSync(localBinaryPath)) {
      return {
        command: localBinaryPath,
        args: ["--stdio"],
        cwd: this.getWorkspaceRoot(),
      };
    }

    return {
      command: "npx",
      args: ["-y", "-p", "pyright", "pyright-langserver", "--stdio"],
      cwd: this.getWorkspaceRoot(),
    };
  }

  private async resolveClangdServer(): Promise<ServerLaunchSpec> {
    const command = await this.ensureGitHubReleaseBinary({
      cacheKey: `clangd-${normalizePlatformLabel()}`,
      repo: "clangd/clangd",
      executableName: "clangd",
      assetUrlForRelease: (release) =>
        release.assets.find(
          (asset) => asset.name === `clangd-${normalizePlatformLabel()}-${release.tag_name}.zip`,
        )?.browser_download_url ?? null,
      extractArchive: extractZipArchive,
    });

    return {
      command,
      args: ["--stdio"],
      cwd: this.getWorkspaceRoot(),
    };
  }

  private async resolveRustAnalyzerServer(): Promise<ServerLaunchSpec> {
    const command = await this.ensureGitHubReleaseBinary({
      cacheKey: `rust-analyzer-${normalizePlatformLabel()}-${normalizeRustArch()}`,
      repo: "rust-lang/rust-analyzer",
      executableName: "rust-analyzer",
      assetUrlForRelease: (release) => {
        const arch = normalizeRustArch();
        const platform = normalizePlatformLabel();

        const expectedAssetNames =
          platform === "mac"
            ? [`rust-analyzer-${arch}-apple-darwin.gz`]
            : platform === "windows"
              ? [`rust-analyzer-${arch}-pc-windows-msvc.zip`]
              : [`rust-analyzer-${arch}-unknown-linux-gnu.gz`, `rust-analyzer-${arch}-unknown-linux-musl.gz`];

        return release.assets.find((asset) => expectedAssetNames.includes(asset.name))?.browser_download_url ?? null;
      },
      extractArchive: async (archivePath, destinationDir) => {
        if (archivePath.endsWith(".gz")) {
          const decompressedBinary = gunzipSync(await fs.readFile(archivePath));
          const binaryPath = path.join(destinationDir, "rust-analyzer");
          await fs.writeFile(binaryPath, decompressedBinary);
          await fs.chmod(binaryPath, 0o755);
          return;
        }

        await extractZipArchive(archivePath, destinationDir);
      },
    });

    return {
      command,
      args: ["--stdio"],
      cwd: this.getWorkspaceRoot(),
    };
  }

  private async resolveCopilotLanguageServer(): Promise<ServerLaunchSpec> {
    return this.resolveNodeLanguageServer(
      "copilot-language-server",
      ["--stdio"],
      "@github/copilot-language-server",
    );
  }

  private async ensureGitHubReleaseBinary(options: {
    cacheKey: string;
    repo: string;
    executableName: string;
    assetUrlForRelease: (release: GitHubRelease) => string | null;
    extractArchive: (archivePath: string, destinationDir: string) => Promise<void>;
  }): Promise<string> {
    const cacheDir = path.join(this.serverCacheRoot, options.cacheKey);
    await ensureDirectory(cacheDir);

    const binaryPath = path.join(cacheDir, options.executableName);
    if (existsSync(binaryPath)) {
      return binaryPath;
    }

    const downloadKey = `${options.cacheKey}:${options.repo}`;
    const cachedDownload = this.downloadPromises.get(downloadKey);
    if (cachedDownload) {
      return cachedDownload;
    }

    const downloadPromise = (async () => {
      const release = await this.fetchLatestRelease(options.repo);
      const assetUrl = options.assetUrlForRelease(release);

      if (!assetUrl) {
        throw new Error(`No release asset found for ${options.repo}`);
      }

      const archiveExt = assetUrl.endsWith(".zip") ? ".zip" : ".gz";
      const archivePath = path.join(cacheDir, `download${archiveExt}`);
      const extractionDir = path.join(cacheDir, "extracted");

      await fs.writeFile(
        path.join(cacheDir, "release.json"),
        JSON.stringify({ tag: release.tag_name, assetUrl }, null, 2),
        "utf8",
      );

      await fs.rm(extractionDir, { recursive: true, force: true }).catch(() => undefined);
      await ensureDirectory(extractionDir);

      await downloadFile(assetUrl, archivePath);
      await options.extractArchive(archivePath, extractionDir);

      const discoveredBinary = await findExecutable(extractionDir, options.executableName);
      if (discoveredBinary) {
        await fs.copyFile(discoveredBinary, binaryPath);
        await fs.chmod(binaryPath, 0o755).catch(() => undefined);
        return binaryPath;
      }

      if (existsSync(binaryPath)) {
        return binaryPath;
      }

      throw new Error(`Could not locate ${options.executableName} after extraction`);
    })().finally(() => {
      this.downloadPromises.delete(downloadKey);
    });

    this.downloadPromises.set(downloadKey, downloadPromise);
    return downloadPromise;
  }

  private async fetchLatestRelease(repo: string): Promise<GitHubRelease> {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        "User-Agent": "iris-language-server-manager",
        Accept: "application/vnd.github+json",
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch release metadata for ${repo}: HTTP ${response.status}`);
    }

    return response.json() as Promise<GitHubRelease>;
  }
}

export const serverManager = new ServerManager();

export default ServerManager;