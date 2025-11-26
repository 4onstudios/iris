import fs from "fs/promises";
import path from "path";
import { exec } from "child_process";
import { promisify } from "util";
import { z } from "zod";

const execAsync = promisify(exec);

/**
 * Tool for getting workspace information
 * @param {Object} params - The parameters for getting workspace info
 * @param {string} [params.workspacePath] - The path to the workspace
 * @param {boolean} [params.includeTree] - Whether to include directory tree
 * @param {number} [params.maxDepth] - Maximum depth for directory tree
 * @returns {Promise<Object>} Object containing workspace information or error
 */
export async function getWorkspaceInfo({
  workspacePath = process.cwd(),
  includeTree = false,
  maxDepth = 3,
}) {
  try {
    const absolutePath = path.resolve(workspacePath);

    // Check if path exists
    try {
      await fs.access(absolutePath, fs.constants.R_OK);
    } catch (err) {
      return {
        success: false,
        error: `Workspace path not found or not readable: ${workspacePath}`,
      };
    }

    const stats = await fs.stat(absolutePath);
    if (!stats.isDirectory()) {
      return {
        success: false,
        error: "Workspace path is not a directory",
      };
    }

    // Get workspace name
    const workspaceName = path.basename(absolutePath);

    // Try to get git information
    let gitInfo = null;
    try {
      const { stdout: branch } = await execAsync(
        "git rev-parse --abbrev-ref HEAD",
        { cwd: absolutePath }
      );
      const { stdout: remote } = await execAsync(
        "git config --get remote.origin.url",
        { cwd: absolutePath }
      );
      const { stdout: rootPath } = await execAsync(
        "git rev-parse --show-toplevel",
        { cwd: absolutePath }
      );

      gitInfo = {
        isGitRepo: true,
        branch: branch.trim(),
        remote: remote.trim(),
        rootPath: rootPath.trim(),
      };

      // Check for uncommitted changes
      const { stdout: status } = await execAsync("git status --porcelain", {
        cwd: absolutePath,
      });
      gitInfo.hasUncommittedChanges = status.trim().length > 0;
      gitInfo.uncommittedFiles = status
        .trim()
        .split("\n")
        .filter(Boolean).length;
    } catch (err) {
      gitInfo = { isGitRepo: false };
    }

    // Try to detect project type by looking for common files
    const projectTypes = [];
    const commonFiles = [
      { file: "package.json", type: "Node.js/JavaScript" },
      { file: "requirements.txt", type: "Python" },
      { file: "Pipfile", type: "Python (Pipenv)" },
      { file: "pyproject.toml", type: "Python (Poetry)" },
      { file: "Cargo.toml", type: "Rust" },
      { file: "go.mod", type: "Go" },
      { file: "pom.xml", type: "Java (Maven)" },
      { file: "build.gradle", type: "Java (Gradle)" },
      { file: "Gemfile", type: "Ruby" },
      { file: "composer.json", type: "PHP" },
      { file: ".csproj", type: ".NET" },
    ];

    for (const { file, type } of commonFiles) {
      try {
        if (file.startsWith(".")) {
          // Special handling for extension-based files
          const files = await fs.readdir(absolutePath);
          if (files.some((f) => f.endsWith(file))) {
            projectTypes.push(type);
          }
        } else {
          await fs.access(path.join(absolutePath, file), fs.constants.F_OK);
          projectTypes.push(type);
        }
      } catch (err) {
        // File doesn't exist, skip
      }
    }

    // Try to read package.json if it exists
    let packageInfo = null;
    try {
      const packageJsonPath = path.join(absolutePath, "package.json");
      const packageJsonContent = await fs.readFile(packageJsonPath, "utf8");
      const packageJson = JSON.parse(packageJsonContent);
      packageInfo = {
        name: packageJson.name,
        version: packageJson.version,
        description: packageJson.description,
        dependencies: Object.keys(packageJson.dependencies || {}),
        devDependencies: Object.keys(packageJson.devDependencies || {}),
        scripts: Object.keys(packageJson.scripts || {}),
      };
    } catch (err) {
      // package.json doesn't exist or is invalid
    }

    // Count files and directories
    let fileCount = 0;
    let dirCount = 0;
    try {
      const entries = await fs.readdir(absolutePath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        if (entry.isDirectory()) dirCount++;
        else fileCount++;
      }
    } catch (err) {
      // Unable to count
    }

    // Optionally build directory tree structure
    let directoryTree = null;
    if (includeTree) {
      try {
        directoryTree = await buildDirectoryTree(absolutePath, maxDepth);
      } catch (err) {
        console.error("Failed to build directory tree:", err);
      }
    }

    return {
      success: true,
      workspacePath: absolutePath,
      workspaceName,
      projectTypes,
      fileCount,
      dirCount,
      git: gitInfo,
      package: packageInfo,
      directoryTree,
    };
  } catch (error) {
    return {
      success: false,
      error: error.message,
    };
  }
}

/**
 * Build a directory tree structure
 */
async function buildDirectoryTree(dirPath, maxDepth = 3, currentDepth = 0) {
  if (currentDepth >= maxDepth) return null;

  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const tree = {
    name: path.basename(dirPath),
    path: dirPath,
    type: "directory",
    children: [],
  };

  const ignorePatterns = [
    "node_modules",
    ".git",
    "dist",
    "build",
    ".next",
    "target",
    "coverage",
    ".cache",
    ".vscode",
    ".idea",
  ];

  for (const entry of entries) {
    // Skip hidden files and common ignore patterns
    if (entry.name.startsWith(".") || ignorePatterns.includes(entry.name)) {
      continue;
    }

    const childPath = path.join(dirPath, entry.name);

    if (entry.isDirectory()) {
      const subTree = await buildDirectoryTree(
        childPath,
        maxDepth,
        currentDepth + 1
      );
      if (subTree) {
        tree.children.push(subTree);
      }
    } else {
      tree.children.push({
        name: entry.name,
        path: childPath,
        type: "file",
      });
    }
  }

  return tree;
}

/**
 * Tool metadata for agent system
 */
export const getWorkspaceInfoTool = {
  description:
    "Get information about the workspace including git status, project type, and structure. Can optionally include the full directory tree to understand the folder structure.",
  parameters: z.object({
    workspacePath: z
      .string()
      .default(process.cwd())
      .describe("The path to the workspace"),
    includeTree: z
      .boolean()
      .default(false)
      .describe(
        "Whether to include the full directory tree structure (useful for understanding folder organization)"
      ),
    maxDepth: z
      .number()
      .default(3)
      .describe(
        "Maximum depth for directory tree (only used if includeTree is true)"
      ),
  }),
  execute: getWorkspaceInfo,
};

export default getWorkspaceInfoTool;
