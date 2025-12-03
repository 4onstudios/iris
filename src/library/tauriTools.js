import { readTextFile, readDir, exists, writeTextFile, mkdir, remove, rename as renameFile } from "@tauri-apps/plugin-fs";

export const tauriTools = {
  async readFile(args) {
    const { filePath, encoding = "utf8" } = args;
    try {
      const content = await readTextFile(filePath);
      return {
        success: true,
        filePath,
        content,
        size: content.length
      };
    } catch (err) {
      return {
        success: false,
        error: err.message,
        filePath
      }
    }
  },

  async writeFile(args) {
    const { filePath, content, createDirectories = true } = args;
    try {
      if (createDirectories) {
        const dir = filePath.substring(0, filePath.lastIndexOf('/'));
        if (dir) {
          await mkdir(dir, { recursive: true }).catch(() => { });
        }
      }
      await writeTextFile(filePath, content);

      return {
        success: true,
        filePath,
        size: content.length,
        message: "File written successfully",
      }
    } catch (err) {
      return {
        success: false,
        error: err.message,
        filePath
      }
    }
  },

  async listDirectory(args) {
    const { dirPath, recursive = false, includeHidden = false, maxDepth = 3 } = args;

    try {
      const pathExists = await exists(dirPath);
      if (!pathExists) {
        return {
          success: false,
          error: `Directory not found: ${dirPath}`
        }
      }

      const listDir = async (path, depth = 0) => {
        if (depth > maxDepth) return [];

        const entries = await readDir(path, { recursive: false });
        const items = [];

        for (const entry of entries) {
          if (!includeHidden && entry.name.startsWith('.')) {
            continue;
          }

          const fullPath = `${path}/${entry.name}`.replace(/\/+/g, '/');

          items.push({
            name: entry.name,
            path: fullPath,
            type: entry.isDirectory ? "directory" : "file"
          })

          if (recursive && entry.isDirectory && depth < maxDepth) {
            const subItems = await listDir(fullPath, depth + 1);
            items.push(...subItems);
          }
        }
        return items;
      };

      const contents = await listDir(dirPath);
      const files = contents.filter(item = item.type === "file");
      const directories = contents.filter(item => item.type === "directory");

      return {
        success: true,
        dirPath,
        totalItems: contents.length,
        fileCount: files.length,
        directoryCount: directories.length,
        contents,
        files,
        directories
      };
    } catch (err) {
      return {
        success: false,
        error: err.message
      }
    }
  },

  async searchFiles(args) {
    const { pattern, filePath, startLine, endLine, cwd } = args;

    try {
      // If specific file path is provided
      if (filePath) {
        const absolutePath = cwd ? `${cwd}/${filePath}`.replace(/\/+/g, '/') : filePath;

        const pathExists = await exists(absolutePath);
        if (!pathExists) {
          return {
            success: false,
            error: `File not found: ${filePath}`,
          };
        }

        const content = await readTextFile(absolutePath);
        const lines = content.split('\n');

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
            content: selectedLines.join('\n'),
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
        const searchDir = async (dir, depth = 0) => {
          if (depth > 3) return [];

          try {
            const entries = await readDir(dir, { recursive: false });
            const matches = [];

            for (const entry of entries) {
              const fullPath = `${dir}/${entry.name}`.replace(/\/+/g, '/');

              // Skip common ignore patterns
              if (['node_modules', '.git', 'dist', 'build'].includes(entry.name)) {
                continue;
              }

              if (entry.isDirectory) {
                const subMatches = await searchDir(fullPath, depth + 1);
                matches.push(...subMatches);
              } else {
                // Simple pattern matching
                const matchPattern = pattern.replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*');
                const regex = new RegExp(matchPattern);

                if (regex.test(entry.name) || regex.test(fullPath)) {
                  matches.push({
                    path: fullPath,
                    relativePath: fullPath.replace(cwd, '').replace(/^\//, ''),
                    name: entry.name,
                  });
                }
              }
            }

            return matches;
          } catch (err) {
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
        error: error.message,
      };
    }
  },

  async grepSearch(args) {
    const { searchText, filePattern = "**/*", cwd, caseSensitive = false, maxResults = 100 } = args;

    try {
      if (!searchText) {
        return {
          success: false,
          error: "Search text is required",
        };
      }

      const searchPattern = new RegExp(
        searchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        caseSensitive ? 'g' : 'gi'
      );

      const results = [];
      let totalMatches = 0;

      const searchInDir = async (dir, depth = 0) => {
        if (depth > 3 || totalMatches >= maxResults) return;

        try {
          const entries = await readDir(dir, { recursive: false });

          for (const entry of entries) {
            if (totalMatches >= maxResults) break;

            const fullPath = `${dir}/${entry.name}`.replace(/\/+/g, '/');

            if (['node_modules', '.git', 'dist', 'build'].includes(entry.name)) {
              continue;
            }

            if (entry.isDirectory) {
              await searchInDir(fullPath, depth + 1);
            } else {
              try {
                const content = await readTextFile(fullPath);
                const lines = content.split('\n');
                const fileMatches = [];

                for (let i = 0; i < lines.length; i++) {
                  if (totalMatches >= maxResults) break;

                  const line = lines[i];
                  const matches = [...line.matchAll(searchPattern)];

                  if (matches.length > 0) {
                    fileMatches.push({
                      lineNumber: i + 1,
                      line: line,
                      matches: matches.map(m => ({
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
                    relativePath: fullPath.replace(cwd, '').replace(/^\//, ''),
                    matchCount: fileMatches.length,
                    matches: fileMatches,
                  });
                }
              } catch (err) {
                // Skip files that can't be read
              }
            }
          }
        } catch (err) {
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
        error: error.message,
      };
    }
  },

  async getWorkspaceInfo(args) {
    const { workspacePath, includeTree = false, maxDepth = 3 } = args;

    console.group('🔧 getWorkspaceInfo Tool');
    console.log('📁 Workspace Path:', workspacePath);
    console.log('🌳 Include Tree:', includeTree);

    try {
      // ✅ Check if path exists
      console.log('🔍 Checking if path exists...');
      const pathExists = await exists(workspacePath);
      console.log('📊 Path exists:', pathExists);

      if (!pathExists) {
        console.error('❌ Workspace path does not exist');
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
        console.log('🌲 Building directory tree...');

        const buildTree = async (dir, depth = 0) => {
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
              if (entry.name.startsWith('.') ||
                ['node_modules', 'dist', 'build', '.git'].includes(entry.name)) {
                console.log(`  ⏭️ Skipping: ${entry.name}`);
                continue;
              }

              const fullPath = `${dir}/${entry.name}`.replace(/\/+/g, '/');

              if (entry.isDirectory) {
                dirCount++;
                const children = depth < maxDepth ? await buildTree(fullPath, depth + 1) : [];
                items.push({
                  name: entry.name,
                  path: fullPath,
                  type: 'directory',
                  children,
                });
              } else {
                fileCount++;
                items.push({
                  name: entry.name,
                  path: fullPath,
                  type: 'file',
                });
              }
            }

            return items;
          } catch (err) {
            console.error(`❌ Error reading directory ${dir}:`, err.message);
            return [];
          }
        };

        tree = await buildTree(workspacePath);
        console.log(`✅ Tree built: ${dirCount} directories, ${fileCount} files`);
      }

      const workspaceName = workspacePath.split('/').pop() || workspacePath.split('\\').pop();

      console.log('✅ Success!');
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
      console.error('❌ getWorkspaceInfo error:', error);
      console.error('Error message:', error.message);
      console.error('Error stack:', error.stack);
      console.groupEnd();

      return {
        success: false,
        error: error.message || String(error),
        workspacePath,
      };
    }
  },

  async editFile(args) {
    const { filePath, oldContent, newContent, startLine, endLine, lineContent } = args;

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
        const lines = currentContent.split('\n');

        if (startLine < 1 || startLine > lines.length) {
          return {
            success: false,
            error: `Start line ${startLine} is out of range`,
          };
        }

        const start = startLine - 1;
        const end = endLine !== undefined ? endLine : startLine;

        lines.splice(start, end - startLine + 1, lineContent);
        updatedContent = lines.join('\n');
      } else {
        return {
          success: false,
          error: "Must provide either (oldContent + newContent) or (startLine + lineContent)",
        };
      }

      await writeTextFile(filePath, updatedContent);

      return {
        success: true,
        filePath,
        size: updatedContent.length,
        message: "File edited successfully",
      };
    } catch (error) {
      return {
        success: false,
        error: error.message,
      };
    }
  },

  async deleteFile(args) {
    const { filePath } = args;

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
        error: error.message,
      };
    }
  },

  async renameFile(args) {
    const { oldPath, newPath } = args;

    try {
      const pathExists = await exists(oldPath);
      if (!pathExists) {
        return {
          success: false,
          error: `Source file not found: ${oldPath}`,
        };
      }

      // Create destination directory if needed
      const destDir = newPath.substring(0, newPath.lastIndexOf('/'));
      if (destDir) {
        await mkdir(destDir, { recursive: true }).catch(() => { });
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
        error: error.message,
      };
    }
  },

  async createDirectory(args) {
    const { dirPath, recursive = true } = args;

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
        error: error.message,
      };
    }
  },

  async getSymbols(args) {
    // Simplified version - full implementation would need a parser
    return {
      success: false,
      error: "getSymbols not yet fully implemented in Tauri mode. Use readFile to view code.",
    };
  },

  async runTerminalCommand(args) {
    // Terminal commands would require shell plugin
    return {
      success: false,
      error: "Terminal commands not yet implemented in Tauri mode",
    };
  },

  async applyDiff(args) {
    return {
      success: false,
      error: "applyDiff not implemented. Use editFile instead.",
    };
  },
};

// The List of tools that should be executed locally in Tauri
export const TAURI_LOCAL_TOOLS = [
  'readFile',
  'writeFile',
  'listDirectory',
  'searchFiles',
  'grepSearch',
  'getWorkspaceInfo',
  'editFile',
  'deleteFile',
  'renameFile',
  'createDirectory',
  'getSymbols',
  'runTerminalCommand',
  'applyDiff',
];