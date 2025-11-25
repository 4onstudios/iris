import fs from "fs/promises";
import path from "path";
import { z } from "zod";

/**
 * Tool for listing directory contents
 * @param {Object} params - The parameters for listing a directory
 * @param {string} params.dirPath - The path to the directory to list
 * @param {boolean} [params.recursive=false] - Whether to list recursively
 * @param {boolean} [params.includeHidden=false] - Whether to include hidden files
 * @param {number} [params.maxDepth=3] - Maximum depth for recursive listing
 * @returns {Promise<Object>} Object containing success status and directory contents or error
 */
export async function listDirectory({
  dirPath,
  recursive = false,
  includeHidden = false,
  maxDepth = 3,
}) {
  try {
    // Validate input
    if (!dirPath) {
      return {
        success: false,
        error: "Directory path is required",
      };
    }

    // Resolve to absolute path
    const absolutePath = path.resolve(dirPath);

    // Check if directory exists
    try {
      await fs.access(absolutePath, fs.constants.R_OK);
    } catch (err) {
      return {
        success: false,
        error: `Directory not found or not readable: ${dirPath}`,
      };
    }

    // Check if it's a directory
    const stats = await fs.stat(absolutePath);
    if (!stats.isDirectory()) {
      return {
        success: false,
        error: `Path is not a directory: ${dirPath}`,
      };
    }

    // List directory contents
    const listDir = async (dir, depth = 0) => {
      if (depth > maxDepth) return [];

      const entries = await fs.readdir(dir, { withFileTypes: true });
      const items = [];

      for (const entry of entries) {
        // Skip hidden files if not included
        if (!includeHidden && entry.name.startsWith(".")) {
          continue;
        }

        const fullPath = path.join(dir, entry.name);
        const relativePath = path.relative(absolutePath, fullPath);
        const itemStats = await fs.stat(fullPath);

        const item = {
          name: entry.name,
          path: fullPath,
          relativePath,
          type: entry.isDirectory() ? "directory" : "file",
          size: itemStats.size,
          modified: itemStats.mtime,
          created: itemStats.birthtime,
        };

        items.push(item);

        // Recursively list subdirectories
        if (recursive && entry.isDirectory()) {
          const subItems = await listDir(fullPath, depth + 1);
          items.push(...subItems);
        }
      }

      return items;
    };

    const contents = await listDir(absolutePath);

    // Separate files and directories
    const files = contents.filter((item) => item.type === "file");
    const directories = contents.filter((item) => item.type === "directory");

    return {
      success: true,
      dirPath: absolutePath,
      totalItems: contents.length,
      fileCount: files.length,
      directoryCount: directories.length,
      contents,
      files,
      directories,
    };
  } catch (error) {
    return {
      success: false,
      error: error.message,
    };
  }
}

/**
 * Tool metadata for agent system
 */
export const listDirectoryTool = {
  description: "List the contents of a directory, optionally recursively",
  parameters: z.object({
    dirPath: z.string().describe("The path to the directory to list"),
    recursive: z
      .boolean()
      .default(false)
      .describe("Whether to list recursively"),
    includeHidden: z
      .boolean()
      .default(false)
      .describe("Whether to include hidden files (starting with .)"),
    maxDepth: z
      .number()
      .default(3)
      .describe("Maximum depth for recursive listing"),
  }),
  execute: listDirectory,
};

export default listDirectoryTool;
