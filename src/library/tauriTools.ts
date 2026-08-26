// Tauri API functions - imported dynamically to avoid build errors in web mode
import { tauriImport } from "./tauriImport";
import { openDiffTab } from "./diff/diffEventBridge";
import { getWorkspaceTree } from "./workspaceIdentity";
import { escapeRegExp } from "./regexEscape";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let readTextFile: any, readDir: any, exists: any, writeTextFile: any, mkdir: any, remove: any, renameFile: any;
let tauriImportsInitialized = false;

type AnyArgs = Record<string, any>;

const getErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// Same hash algorithm used in ChatMessage.tsx so diffKeys are consistent
const hashString = (str: string): string => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
};

/**
 * VS Code-style: emit OPEN_DIFF_TAB immediately at the point of file write,
 * independent of chat message rendering or tool name matching.
 */
const emitFileWritten = ({
  filePath,
  oldContent,
  newContent,
  diff,
  linesAdded,
  linesRemoved,
}: {
  filePath: string;
  oldContent: string;
  newContent: string;
  diff: string;
  linesAdded: number;
  linesRemoved: number;
}) => {
  console.log("[DIFF-TRACE] Tauri file mutation produced diff", {
    filePath,
    oldLength: oldContent.length,
    newLength: newContent.length,
    diffLength: diff.length,
    linesAdded,
    linesRemoved,
  });
  if (!diff || oldContent === newContent) {
    console.warn("[DIFF-TRACE] Tauri diff dispatch skipped", {
      filePath,
      reason: !diff ? "empty-diff" : "contents-identical",
    });
    return;
  }
  openDiffTab({
    filePath,
    diffContent: diff,
    linesAdded,
    linesRemoved,
    originalContent: oldContent,
    modifiedContent: newContent,
    fileExisted: true,
    diffKey: `${filePath}-${hashString(diff)}`,
  });
  console.log("[DIFF-TRACE] Tauri file mutation dispatched openDiffTab", { filePath });
};

// Initialize Tauri imports only when in Tauri environment
const initTauriImports = async () => {
  if (tauriImportsInitialized) return; // Already initialized

  if (typeof window !== "undefined" && window.__TAURI__) {
    try {
      const fs = await tauriImport("@tauri-apps/api/fs");
      readTextFile = fs.readTextFile;
      readDir = fs.readDir;
      exists = fs.exists;
      writeTextFile = fs.writeTextFile;
      mkdir = fs.mkdir;
      remove = fs.remove;
      renameFile = fs.rename;
      tauriImportsInitialized = true;
    } catch (err) {
      console.warn("Failed to load Tauri FS API:", err);
    }
  }
};

export const tauriTools = {
  async readFile(args: AnyArgs) {
    const { filePath, encoding = "utf8", isWebMode = false } = args;
    void encoding;

    // Web Mode Support
    if (isWebMode && typeof window !== "undefined" && window.directoryHandle) {
      try {
        // Helper to get file handle from path
        const getFileHandle = async (root: any, path: string) => {
          const parts = path.split("/").filter((p: string) => p && p !== ".");
          let current = root;

          // Navigate to directory
          for (let i = 0; i < parts.length - 1; i++) {
            current = await current.getDirectoryHandle(parts[i]);
          }

          // Get file
          return await current.getFileHandle(parts[parts.length - 1]);
        };

        // Remove workspace prefix if present
        const cleanPath = filePath
          .replace(/^\/workspace\/[^/]+\//, "")
          .replace(/^\//, "");
        const fileHandle = await getFileHandle(
          window.directoryHandle,
          cleanPath,
        );
        const file = await fileHandle.getFile();
        const content = await file.text();

        return {
          success: true,
          filePath,
          content,
          size: content.length,
        };
      } catch (err) {
        return {
          success: false,
          error: `Web Read Error: ${getErrorMessage(err)}`,
          filePath,
        };
      }
    }

    // Initialize Tauri imports if needed
    if (!readTextFile) await initTauriImports();

    try {
      const content = await readTextFile(filePath);
      return {
        success: true,
        filePath,
        content,
        size: content.length,
      };
    } catch (err) {
      return {
        success: false,
        error: getErrorMessage(err),
        filePath,
      };
    }
  },

  async writeFile(args: AnyArgs) {
    const {
      filePath,
      content,
      createDirectories = true,
      isWebMode = false,
    } = args;

    // Web Mode Support
    if (isWebMode && typeof window !== "undefined" && window.directoryHandle) {
      try {
        const cleanPath = filePath
          .replace(/^\/workspace\/[^/]+\//, "")
          .replace(/^\//, "");
        const parts = cleanPath.split("/").filter((p: string) => p && p !== ".");
        let current = window.directoryHandle;

        // Try to read existing content for diff
        let oldContent = "";
        try {
          const fileHandle = await current.getFileHandle(
            parts[parts.length - 1],
          );
          const file = await fileHandle.getFile();
          oldContent = await file.text();
        } catch {
          // File doesn't exist yet, oldContent stays empty
        }

        // Create/Navigate directories
        for (let i = 0; i < parts.length - 1; i++) {
          current = await current.getDirectoryHandle(parts[i], {
            create: true,
          });
        }

        // Get file handle and write
        const fileHandle = await current.getFileHandle(
          parts[parts.length - 1],
          { create: true },
        );
        const writable = await fileHandle.createWritable();
        await writable.write(content);
        await writable.close();

        // Generate diff for UI display
        const { createTwoFilesPatch } = await import("diff");
        const fileName = filePath.split("/").pop();
        const diff = createTwoFilesPatch(
          fileName,
          fileName,
          oldContent,
          content,
          "original",
          "modified",
        );

        // Calculate lines added/removed
        const diffLines = diff.split("\n");
        let linesAdded = 0;
        let linesRemoved = 0;
        diffLines.forEach((line: string) => {
          if (line.startsWith("+") && !line.startsWith("+++")) {
            linesAdded++;
          } else if (line.startsWith("-") && !line.startsWith("---")) {
            linesRemoved++;
          }
        });

        emitFileWritten({ filePath, oldContent, newContent: content, diff, linesAdded, linesRemoved });
        return {
          success: true,
          filePath,
          size: content.length,
          message: "File written successfully (Web)",
          diff,
          linesAdded,
          linesRemoved,
          oldContent,
          newContent: content,
        };
      } catch (err) {
        return {
          success: false,
          error: `Web Write Error: ${getErrorMessage(err)}`,
          filePath,
        };
      }
    }

    // Initialize Tauri imports if needed
    if (!writeTextFile) await initTauriImports();

    try {
      // Try to read existing content for diff
      let oldContent = "";
      try {
        const pathExists = await exists(filePath);
        if (pathExists) {
          oldContent = await readTextFile(filePath);
        }
      } catch {
        // File doesn't exist yet
      }

      if (createDirectories) {
        const dir = filePath.substring(0, filePath.lastIndexOf("/"));
        if (dir) {
          await mkdir(dir, { recursive: true }).catch(() => {});
        }
      }
      await writeTextFile(filePath, content);

      // Generate diff for UI display
      const { createTwoFilesPatch } = await import("diff");
      const fileName = filePath.split("/").pop();
      const diff = createTwoFilesPatch(
        fileName,
        fileName,
        oldContent,
        content,
        "original",
        "modified",
      );

      // Calculate lines added/removed
      const diffLines = diff.split("\n");
      let linesAdded = 0;
      let linesRemoved = 0;
      diffLines.forEach((line: string) => {
        if (line.startsWith("+") && !line.startsWith("+++")) {
          linesAdded++;
        } else if (line.startsWith("-") && !line.startsWith("---")) {
          linesRemoved++;
        }
      });

      emitFileWritten({ filePath, oldContent, newContent: content, diff, linesAdded, linesRemoved });
      return {
        success: true,
        filePath,
        size: content.length,
        message: "File written successfully",
        diff,
        linesAdded,
        linesRemoved,
        oldContent,
        newContent: content,
      };
    } catch (err) {
      return {
        success: false,
        error: getErrorMessage(err),
        filePath,
      };
    }
  },

  async listDirectory(args: AnyArgs) {
    const {
      dirPath,
      recursive = false,
      includeHidden = false,
      maxDepth = 3,
      isWebMode = false,
    } = args;

    // Web Mode Support
    if (isWebMode && typeof window !== "undefined" && window.directoryHandle) {
      try {
        const cleanPath = dirPath
          .replace(/^\/workspace\/[^/]+\//, "")
          .replace(/^\//, "");
        let rootHandle = window.directoryHandle;

        // Navigate to target directory if not root
        if (cleanPath && cleanPath !== ".") {
          const parts = cleanPath.split("/").filter((p: string) => p && p !== ".");
          for (const part of parts) {
            rootHandle = await rootHandle.getDirectoryHandle(part);
          }
        }

        const listDir = async (
          handle: any,
          currentPath: string,
          depth: number,
        ): Promise<any[]> => {
          if (depth > maxDepth) return [];

          const items: any[] = [];
          for await (const entry of handle.values()) {
            if (!includeHidden && entry.name.startsWith(".")) continue;

            const fullPath = currentPath
              ? `${currentPath}/${entry.name}`
              : entry.name;

            items.push({
              name: entry.name,
              path: fullPath,
              type: entry.kind === "directory" ? "directory" : "file",
            });

            if (recursive && entry.kind === "directory" && depth < maxDepth) {
              const subItems = await listDir(entry, fullPath, depth + 1);
              items.push(...subItems);
            }
          }
          return items;
        };

        const contents = await listDir(rootHandle, cleanPath, 0);
        const files = contents.filter((item: any) => item.type === "file");
        const directories = contents.filter(
          (item: any) => item.type === "directory",
        );

        return {
          success: true,
          dirPath,
          totalItems: contents.length,
          fileCount: files.length,
          directoryCount: directories.length,
          contents,
          files,
          directories,
        };
      } catch (err) {
        return {
          success: false,
          error: `Web List Error: ${getErrorMessage(err)}`,
        };
      }
    }

    // Initialize Tauri imports if needed
    if (!exists) await initTauriImports();

    try {
      const pathExists = await exists(dirPath);
      if (!pathExists) {
        return {
          success: false,
          error: `Directory not found: ${dirPath}`,
        };
      }

      const listDir = async (path: string, depth = 0): Promise<any[]> => {
        if (depth > maxDepth) return [];

        const entries = await readDir(path, { recursive: false });
        const items: any[] = [];

        for (const entry of entries) {
          if (!includeHidden && entry.name.startsWith(".")) {
            continue;
          }

          const fullPath = `${path}/${entry.name}`.replace(/\/+/g, "/");

          items.push({
            name: entry.name,
            path: fullPath,
            type: entry.isDirectory ? "directory" : "file",
          });

          if (recursive && entry.isDirectory && depth < maxDepth) {
            const subItems = await listDir(fullPath, depth + 1);
            items.push(...subItems);
          }
        }
        return items;
      };

      const contents = await listDir(dirPath);
      const files = contents.filter((item: any) => item.type === "file");
      const directories = contents.filter((item: any) => item.type === "directory");

      return {
        success: true,
        dirPath,
        totalItems: contents.length,
        fileCount: files.length,
        directoryCount: directories.length,
        contents,
        files,
        directories,
      };
    } catch (err) {
      return {
        success: false,
        error: getErrorMessage(err),
      };
    }
  },

  async searchFiles(args: AnyArgs) {
    const {
      pattern,
      filePath,
      startLine,
      endLine,
      cwd,
      isWebMode = false,
    } = args;

    // Web Mode Support
    if (isWebMode && typeof window !== "undefined" && window.directoryHandle) {
      try {
        // Helper to search files recursively
        const searchDir = async (
          dirHandle: any,
          currentPath = "",
          depth = 0,
        ): Promise<any[]> => {
          if (depth > 3) return [];

          const matches: any[] = [];
          for await (const entry of dirHandle.values()) {
            const fullPath = currentPath
              ? `${currentPath}/${entry.name}`
              : entry.name;

            // Skip common ignore patterns
            if (
              ["node_modules", ".git", "dist", "build"].includes(entry.name)
            ) {
              continue;
            }

            if (entry.kind === "directory") {
              const subMatches = await searchDir(entry, fullPath, depth + 1);
              matches.push(...subMatches);
            } else if (entry.kind === "file") {
              // Simple pattern matching
              const matchPattern = pattern
                .replace(/\*\*/g, ".*")
                .replace(/\*/g, "[^/]*");
              const regex = new RegExp(matchPattern);

              if (regex.test(entry.name) || regex.test(fullPath)) {
                matches.push({
                  path: fullPath,
                  relativePath: fullPath,
                  name: entry.name,
                });
              }
            }
          }
          return matches;
        };

        const files = await searchDir(window.directoryHandle);

        return {
          success: true,
          pattern,
          count: files.length,
          files,
        };
      } catch (err) {
        return {
          success: false,
          error: `Web Search Error: ${getErrorMessage(err)}`,
        };
      }
    }

    // Initialize Tauri imports if needed
    if (!exists) await initTauriImports();

    try {
      // If specific file path is provided
      if (filePath) {
        const absolutePath = cwd
          ? `${cwd}/${filePath}`.replace(/\/+/g, "/")
          : filePath;

        const pathExists = await exists(absolutePath);
        if (!pathExists) {
          return {
            success: false,
            error: `File not found: ${filePath}`,
          };
        }

        const content = await readTextFile(absolutePath);
        const lines = content.split("\n");

        // If line range specified
        if (startLine !== undefined || endLine !== undefined) {
          const start = Math.max(1, startLine || 1) - 1;
          const end = endLine !== undefined ? endLine : lines.length;

          if (start >= lines.length) {
            return {
              success: false,
              error: `Start line ${startLine} exceeds file length (${lines.length} lines)`,
            };
          }

          const selectedLines = lines.slice(start, end);

          return {
            success: true,
            filePath: absolutePath,
            startLine: start + 1,
            endLine: Math.min(end, lines.length),
            totalLines: lines.length,
            content: selectedLines.join("\n"),
            lines: selectedLines,
            size: content.length,
          };
        }

        return {
          success: true,
          filePath: absolutePath,
          totalLines: lines.length,
          content,
          lines,
          size: content.length,
        };
      }

      // If pattern is provided, search for matching files
      if (pattern && cwd) {
        const searchDir = async (dir: string, depth = 0): Promise<any[]> => {
          if (depth > 3) return [];

          try {
            const entries = await readDir(dir, { recursive: false });
            const matches: any[] = [];

            for (const entry of entries) {
              const fullPath = `${dir}/${entry.name}`.replace(/\/+/g, "/");

              // Skip common ignore patterns
              if (
                ["node_modules", ".git", "dist", "build"].includes(entry.name)
              ) {
                continue;
              }

              if (entry.isDirectory) {
                const subMatches = await searchDir(fullPath, depth + 1);
                matches.push(...subMatches);
              } else {
                // Simple pattern matching
                const matchPattern = pattern
                  .replace(/\*\*/g, ".*")
                  .replace(/\*/g, "[^/]*");
                const regex = new RegExp(matchPattern);

                if (regex.test(entry.name) || regex.test(fullPath)) {
                  matches.push({
                    path: fullPath,
                    relativePath: fullPath.replace(cwd, "").replace(/^\//, ""),
                    name: entry.name,
                  });
                }
              }
            }

            return matches;
          } catch (_err) {
            return [];
          }
        };

        const files = await searchDir(cwd);

        return {
          success: true,
          pattern,
          count: files.length,
          files,
        };
      }

      return {
        success: false,
        error: "Either pattern or filePath must be provided",
      };
    } catch (error) {
      return {
        success: false,
        error: getErrorMessage(error),
      };
    }
  },

  async grepSearch(args: AnyArgs) {
    const {
      searchText,
      filePattern = "**/*",
      cwd,
      caseSensitive = false,
      maxResults = 100,
      isWebMode = false,
    } = args;
    void filePattern;

    // Web Mode Support
    if (isWebMode && typeof window !== "undefined" && window.directoryHandle) {
      try {
        const results: any[] = [];
        const searchPattern = caseSensitive
          ? new RegExp(escapeRegExp(searchText))
          : new RegExp(escapeRegExp(searchText), "i");

        // Helper to search files recursively
        const searchInDir = async (
          dirHandle: any,
          currentPath = "",
          depth = 0,
        ): Promise<void> => {
          if (depth > 3 || results.length >= maxResults) return;

          for await (const entry of dirHandle.values()) {
            if (results.length >= maxResults) break;

            const fullPath = currentPath
              ? `${currentPath}/${entry.name}`
              : entry.name;

            // Skip common ignore patterns
            if (
              ["node_modules", ".git", "dist", "build"].includes(entry.name)
            ) {
              continue;
            }

            if (entry.kind === "directory") {
              await searchInDir(entry, fullPath, depth + 1);
            } else if (entry.kind === "file") {
              try {
                const file = await entry.getFile();
                const content = await file.text();
                const lines = content.split("\n");

                const matches: any[] = [];
                lines.forEach((line: string, index: number) => {
                  if (searchPattern.test(line)) {
                    matches.push({
                      lineNumber: index + 1,
                      line: line.trim(),
                    });
                  }
                });

                if (matches.length > 0) {
                  results.push({
                    filePath: fullPath,
                    matches,
                  });
                }
              } catch (err) {
                // Skip files that can't be read
              }
            }
          }
        };

        await searchInDir(window.directoryHandle);

        return {
          success: true,
          searchText,
          results,
          totalMatches: results.reduce((sum, r) => sum + r.matches.length, 0),
        };
      } catch (err) {
        return {
          success: false,
          error: `Web Grep Error: ${getErrorMessage(err)}`,
        };
      }
    }

    try {
      if (!searchText) {
        return {
          success: false,
          error: "Search text is required",
        };
      }

      const searchPattern = new RegExp(
        escapeRegExp(searchText),
        caseSensitive ? "g" : "gi",
      );

      const results: any[] = [];
      let totalMatches = 0;

      const searchInDir = async (dir: string, depth = 0): Promise<void> => {
        if (depth > 3 || totalMatches >= maxResults) return;

        try {
          const entries = await readDir(dir, { recursive: false });

          for (const entry of entries) {
            if (totalMatches >= maxResults) break;

            const fullPath = `${dir}/${entry.name}`.replace(/\/+/g, "/");

            if (
              ["node_modules", ".git", "dist", "build"].includes(entry.name)
            ) {
              continue;
            }

            if (entry.isDirectory) {
              await searchInDir(fullPath, depth + 1);
            } else {
              try {
                const content = await readTextFile(fullPath);
                const lines = content.split("\n");
                const fileMatches: any[] = [];

                for (let i = 0; i < lines.length; i++) {
                  if (totalMatches >= maxResults) break;

                  const line = lines[i];
                  const matches = [...line.matchAll(searchPattern)];

                  if (matches.length > 0) {
                    fileMatches.push({
                      lineNumber: i + 1,
                      line: line,
                      matches: matches.map((m) => ({
                        text: m[0],
                        index: m.index,
                      })),
                    });
                    totalMatches++;
                  }
                }

                if (fileMatches.length > 0) {
                  results.push({
                    file: fullPath,
                    relativePath: fullPath.replace(cwd, "").replace(/^\//, ""),
                    matchCount: fileMatches.length,
                    matches: fileMatches,
                  });
                }
              } catch (_err) {
                // Skip files that can't be read
              }
            }
          }
        } catch (_err) {
          // Skip directories that can't be read
        }
      };

      if (cwd) {
        await searchInDir(cwd);
      }

      return {
        success: true,
        searchText,
        caseSensitive,
        filesWithMatches: results.length,
        totalMatches,
        results,
      };
    } catch (error) {
      return {
        success: false,
        error: getErrorMessage(error),
      };
    }
  },

  async getWorkspaceInfo(args: AnyArgs) {
    const {
      workspacePath,
      includeTree = false,
      maxDepth = 3,
      isWebMode = false,
    } = args;

    console.group("🔧 getWorkspaceInfo Tool");
    console.log("📁 Workspace Path (raw):", workspacePath);
    console.log("🌳 Include Tree:", includeTree);
    console.log("🌐 Web Mode:", isWebMode);
    console.log("📦 All args:", args);

    try {
      // ✅ WEB/TAURI MODE: Use window.workspaceStructure or window.tauriWorkspaceStructure
      const structure = getWorkspaceTree() as any;
      if (structure) {
        console.log("📦 Using cached workspace structure:", structure.name);

        // Count files and directories
        let fileCount = 0;
        let dirCount = 0;

        const countItems = (node: any): void => {
          if (node.type === "file") {
            fileCount++;
          } else if (node.type === "folder") {
            dirCount++;
            if (node.children) {
              node.children.forEach(countItems);
            }
          }
        };

        if (structure.children) {
          structure.children.forEach(countItems);
        }

        console.log(
          `✅ Web workspace: ${dirCount} directories, ${fileCount} files`,
        );
        console.groupEnd();

        return {
          success: true,
          workspacePath: structure.path || structure.name,
          workspaceName: structure.name,
          fileCount,
          dirCount,
          directoryTree: includeTree ? structure.children : null,
          projectTypes: [], // Could detect from file names
          isCachedStructure: true,
        };
      }

      // ✅ TAURI/NATIVE MODE: Use file system APIs

      // Initialize Tauri imports if needed
      if (!exists) await initTauriImports();

      // Validate workspacePath
      if (!workspacePath) {
        console.error("❌ No workspace path provided");
        console.groupEnd();
        return {
          success: false,
          error:
            "workspacePath is required for native mode. Please provide an absolute path.",
        };
      }

      console.log("🔍 Checking if path exists...");
      const pathExists = await exists(workspacePath);
      console.log("📊 Path exists:", pathExists);

      if (!pathExists) {
        console.error("❌ Workspace path does not exist:", workspacePath);
        console.groupEnd();
        return {
          success: false,
          error: `Workspace path does not exist: ${workspacePath}`,
        };
      }

      let tree = null;
      let fileCount = 0;
      let dirCount = 0;

      if (includeTree) {
        console.log("🌲 Building directory tree...");

        const buildTree = async (dir: string, depth = 0): Promise<any[]> => {
          if (depth > maxDepth) {
            console.log(`⏸️ Max depth ${maxDepth} reached at: ${dir}`);
            return [];
          }

          try {
            console.log(`📂 Reading directory (depth ${depth}): ${dir}`);
            const entries = await readDir(dir, { recursive: false });
            console.log(`  ✅ Found ${entries.length} entries`);

            const items = [];

            for (const entry of entries) {
              if (
                entry.name.startsWith(".") ||
                ["node_modules", "dist", "build", ".git"].includes(entry.name)
              ) {
                console.log(`  ⏭️ Skipping: ${entry.name}`);
                continue;
              }

              const fullPath = `${dir}/${entry.name}`.replace(/\/+/g, "/");

              if (entry.isDirectory) {
                dirCount++;
                const children =
                  depth < maxDepth ? await buildTree(fullPath, depth + 1) : [];
                items.push({
                  name: entry.name,
                  path: fullPath,
                  type: "directory",
                  children,
                });
              } else {
                fileCount++;
                items.push({
                  name: entry.name,
                  path: fullPath,
                  type: "file",
                });
              }
            }

            return items;
          } catch (err) {
            console.error(
              `❌ Error reading directory ${dir}:`,
              getErrorMessage(err) || "Unknown error",
            );
            return [];
          }
        };

        tree = await buildTree(workspacePath);
        console.log(
          `✅ Tree built: ${dirCount} directories, ${fileCount} files`,
        );
      }

      const workspaceName =
        workspacePath.split("/").pop() || workspacePath.split("\\").pop();

      console.log("✅ Success!");
      console.groupEnd();

      return {
        success: true,
        workspacePath,
        workspaceName,
        fileCount,
        dirCount,
        directoryTree: tree,
      };
    } catch (error) {
      console.error("❌ getWorkspaceInfo error:", error);
      const normalizedError = error instanceof Error ? error : undefined;
      console.error("Error message:", getErrorMessage(error));
      console.error("Error stack:", normalizedError?.stack);
      console.groupEnd();

      return {
        success: false,
        error: getErrorMessage(error),
        workspacePath,
      };
    }
  },

  async editFile(args: AnyArgs) {
    const {
      filePath,
      oldContent,
      newContent,
      startLine,
      endLine,
      lineContent,
    } = args;

    // Initialize Tauri imports if needed
    if (!exists) await initTauriImports();

    try {
      const pathExists = await exists(filePath);
      if (!pathExists) {
        return {
          success: false,
          error: `File not found: ${filePath}`,
        };
      }

      const currentContent = await readTextFile(filePath);

      let updatedContent;

      // Mode 1: Replace by content matching
      if (oldContent !== undefined && newContent !== undefined) {
        if (!currentContent.includes(oldContent)) {
          return {
            success: false,
            error: "Old content not found in file. Content must match exactly.",
          };
        }
        updatedContent = currentContent.replace(oldContent, newContent);
      }
      // Mode 2: Replace by line numbers
      else if (startLine !== undefined && lineContent !== undefined) {
        const lines = currentContent.split("\n");

        if (startLine < 1 || startLine > lines.length) {
          return {
            success: false,
            error: `Start line ${startLine} is out of range`,
          };
        }

        const start = startLine - 1;
        const end = endLine !== undefined ? endLine : startLine;

        lines.splice(start, end - startLine + 1, lineContent);
        updatedContent = lines.join("\n");
      } else {
        return {
          success: false,
          error:
            "Must provide either (oldContent + newContent) or (startLine + lineContent)",
        };
      }

      await writeTextFile(filePath, updatedContent);

      console.log("[DIFF-TRACE] Tauri editFile wrote file", {
        filePath,
        oldLength: currentContent.length,
        newLength: updatedContent.length,
      });

      // Generate diff for UI display
      const { createTwoFilesPatch } = await import("diff");
      const fileName = filePath.split("/").pop();
      const diff = createTwoFilesPatch(
        fileName,
        fileName,
        currentContent,
        updatedContent,
        "original",
        "modified",
      );

      // Calculate lines added/removed from diff
      const diffLines = diff.split("\n");
      let linesAdded = 0;
      let linesRemoved = 0;
      diffLines.forEach((line: string) => {
        if (line.startsWith("+") && !line.startsWith("+++")) {
          linesAdded++;
        } else if (line.startsWith("-") && !line.startsWith("---")) {
          linesRemoved++;
        }
      });

      emitFileWritten({ filePath, oldContent: currentContent, newContent: updatedContent, diff, linesAdded, linesRemoved });
      return {
        success: true,
        filePath,
        size: updatedContent.length,
        message: "File edited successfully",
        diff,
        linesAdded,
        linesRemoved,
        oldContent: currentContent,
        newContent: updatedContent,
      };
    } catch (error) {
      return {
        success: false,
        error: getErrorMessage(error),
      };
    }
  },

  async deleteFile(args: AnyArgs) {
    const { filePath } = args;

    // Initialize Tauri imports if needed
    if (!exists) await initTauriImports();

    try {
      const pathExists = await exists(filePath);
      if (!pathExists) {
        return {
          success: false,
          error: `File not found: ${filePath}`,
        };
      }

      await remove(filePath);

      return {
        success: true,
        filePath,
        message: "File deleted successfully",
      };
    } catch (error) {
      return {
        success: false,
        error: getErrorMessage(error),
      };
    }
  },

  async renameFile(args: AnyArgs) {
    const { oldPath, newPath } = args;

    // Initialize Tauri imports if needed
    if (!exists) await initTauriImports();

    try {
      const pathExists = await exists(oldPath);
      if (!pathExists) {
        return {
          success: false,
          error: `Source file not found: ${oldPath}`,
        };
      }

      // Create destination directory if needed
      const destDir = newPath.substring(0, newPath.lastIndexOf("/"));
      if (destDir) {
        await mkdir(destDir, { recursive: true }).catch(() => {});
      }

      await renameFile(oldPath, newPath);

      return {
        success: true,
        oldPath,
        newPath,
        message: "File renamed/moved successfully",
      };
    } catch (error) {
      return {
        success: false,
        error: getErrorMessage(error),
      };
    }
  },

  async createDirectory(args: AnyArgs) {
    const { dirPath, recursive = true } = args;

    // Initialize Tauri imports if needed
    if (!exists) await initTauriImports();

    try {
      const pathExists = await exists(dirPath);
      if (pathExists) {
        return {
          success: true,
          dirPath,
          alreadyExists: true,
          message: "Directory already exists",
        };
      }

      await mkdir(dirPath, { recursive });

      return {
        success: true,
        dirPath,
        alreadyExists: false,
        message: "Directory created successfully",
      };
    } catch (error) {
      return {
        success: false,
        error: getErrorMessage(error),
      };
    }
  },

  async getSymbols(args: AnyArgs) {
    void args;
    // Simplified version - full implementation would need a parser
    return {
      success: false,
      error:
        "getSymbols not yet fully implemented in Tauri mode. Use readFile to view code.",
    };
  },

  async runTerminalCommand(args: AnyArgs) {
    void args;
    // Terminal commands would require shell plugin
    return {
      success: false,
      error: "Terminal commands not yet implemented in Tauri mode",
    };
  },

  async applyDiff(args: AnyArgs) {
    void args;
    return {
      success: false,
      error: "applyDiff not implemented. Use editFile instead.",
    };
  },

  async findFileContent(args: AnyArgs) {
    const { rootFolder, fileName, isWebMode = false } = args;

    // Web mode: Use File System Access API
    if (
      isWebMode &&
      getWorkspaceTree()
    ) {
      const workspaceStructure = getWorkspaceTree() as any;
      // Recursively search the workspace structure
      const searchInStructure = (node: any, currentPath = ""): any => {
        const nodePath = currentPath
          ? `${currentPath}/${node.name}`
          : node.name;

        // Check if this is the file we're looking for
        if (node.type === "file" && node.name === fileName) {
          return {
            found: true,
            path: node.path || nodePath,
            node: node,
          };
        }

        // If it's a folder, search its children
        if (node.type === "folder" && node.children) {
          for (const child of node.children) {
            const result = searchInStructure(child, nodePath);
            if (result.found) {
              return result;
            }
          }
        }

        return { found: false };
      };

      const searchResult = searchInStructure(workspaceStructure);

      if (!searchResult.found) {
        return {
          found: false,
          error: `File not found: ${fileName}`,
        };
      }

      // Now read the file using Tauri readTextFile
      try {
        const content = await readTextFile(searchResult.path);
        return {
          found: true,
          path: searchResult.path,
          content,
        };
      } catch (err) {
        return {
          found: true,
          path: searchResult.path,
          content: null,
          error: `Error reading file: ${getErrorMessage(err)}`,
        };
      }
    }

    // Tauri filesystem mode
    try {
      // Check if root folder exists
      const rootExists = await exists(rootFolder);
      if (!rootExists) {
        return {
          found: false,
          error: `Root folder not found: ${rootFolder}`,
        };
      }

      // Recursively search for the file
      const searchDirectory = async (dirPath: string): Promise<any> => {
        try {
          const entries = await readDir(dirPath);

          for (const entry of entries) {
            const fullPath = `${dirPath}/${entry.name}`;

            if (entry.isDirectory) {
              // Skip common ignore folders
              if (
                ["node_modules", ".git", "dist", "build"].includes(entry.name)
              ) {
                continue;
              }
              // Recursively search subdirectory
              const result = await searchDirectory(fullPath);
              if (result.found) {
                return result;
              }
            } else if (entry.isFile && entry.name === fileName) {
              // Found the file! Read its content
              try {
                const content = await readTextFile(fullPath);
                return {
                  found: true,
                  path: fullPath,
                  content,
                };
              } catch (err) {
                return {
                  found: true,
                  path: fullPath,
                  content: null,
                  error: `Error reading file: ${getErrorMessage(err)}`,
                };
              }
            }
          }

          return { found: false };
        } catch (_err) {
          // Directory not readable, skip
          return { found: false };
        }
      };

      const result = await searchDirectory(rootFolder);

      if (!result.found) {
        return {
          found: false,
          error: `File not found: ${fileName}`,
        };
      }

      return result;
    } catch (err) {
      return {
        found: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};

// The List of tools that should be executed locally in Tauri
export const TAURI_LOCAL_TOOLS = [
  "readFile",
  "writeFile",
  "listDirectory",
  "searchFiles",
  "grepSearch",
  "getWorkspaceInfo",
  "editFile",
  "deleteFile",
  "renameFile",
  "createDirectory",
  "getSymbols",
  "runTerminalCommand",
  "applyDiff",
  "findFileContent",
];
