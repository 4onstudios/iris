import fs from "fs/promises";
import path from "path";
import { z } from "zod";

/**
 * Tool for finding and reading file content by searching through directory tree
 * @param {Object} params - The parameters for finding file content
 * @param {string} params.rootFolder - Root directory to start searching from
 * @param {string} params.fileName - Exact file name to search for (including extension)
 * @param {number} [params.concurrency=32] - Maximum number of parallel filesystem operations
 * @returns {Promise<Object>} Object containing found status, file path, and content or error
 */
export async function findFileContent({
  rootFolder,
  fileName,
  concurrency = 32,
}) {
  try {
    const maxConcurrency = Math.max(1, Math.min(concurrency, 128));

    // Validate root folder
    try {
      const stat = await fs.stat(rootFolder);
      if (!stat.isDirectory()) {
        return {
          found: false,
          error: `rootFolder is not a directory: ${rootFolder}`,
        };
      }
    } catch (err) {
      return {
        found: false,
        error: `rootFolder does not exist or is not accessible: ${rootFolder}`,
      };
    }

    const queue = [rootFolder];
    let found = false;
    let foundPath = "";
    let content = "";

    const workers = Array.from({ length: maxConcurrency }, async () => {
      while (!found) {
        const dir = queue.shift();
        if (!dir) {
          // Nothing left for this worker
          break;
        }

        let entries;
        try {
          entries = await fs.readdir(dir);
        } catch (err) {
          // unreadable dir; skip
          continue;
        }

        for (const entry of entries) {
          if (found) break;

          const fullPath = path.join(dir, entry);

          let stat;
          try {
            stat = await fs.stat(fullPath);
          } catch (err) {
            // cannot stat; skip
            continue;
          }

          if (stat.isFile() && entry === fileName) {
            try {
              content = await fs.readFile(fullPath, "utf8");
              foundPath = fullPath;
              found = true;
              break;
            } catch (err) {
              // can't read; keep searching
              continue;
            }
          }

          if (stat.isDirectory()) {
            queue.push(fullPath);
          }
        }
      }
    });

    await Promise.all(workers);

    if (!found) {
      return {
        found: false,
        error: `File not found: ${fileName}`,
      };
    }

    return {
      found: true,
      path: foundPath,
      content,
    };
  } catch (error) {
    return {
      found: false,
      error: error.message,
    };
  }
}

/**
 * Tool metadata for agent system
 */
export const findFileContentTool = {
  description:
    "Traverse a folder tree starting at rootFolder and return the content of the first file whose name matches fileName. Useful for finding configuration files, specific source files, or any file by exact name across a directory structure.",
  parameters: z.object({
    rootFolder: z.string().describe("Root directory to start searching from"),
    fileName: z
      .string()
      .describe("Exact file name to search for (including extension)"),
    concurrency: z
      .number()
      .int()
      .positive()
      .max(128)
      .default(32)
      .describe(
        "Maximum number of parallel filesystem operations (default: 32, max: 128)"
      ),
  }),
  execute: findFileContent,
};

export default findFileContentTool;
