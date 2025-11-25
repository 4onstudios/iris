import fs from "fs/promises";
import path from "path";
import { z } from "zod";

/**
 * Tool for creating directories
 * @param {Object} params - The parameters for creating a directory
 * @param {string} params.dirPath - The path to the directory to create
 * @param {boolean} [params.recursive=true] - Whether to create parent directories
 * @returns {Promise<Object>} Object containing success status and directory info or error
 */
export async function createDirectory({ dirPath, recursive = true }) {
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

    // Check if directory already exists
    try {
      const stats = await fs.stat(absolutePath);
      if (stats.isDirectory()) {
        return {
          success: true,
          dirPath: absolutePath,
          alreadyExists: true,
          message: "Directory already exists",
        };
      } else {
        return {
          success: false,
          error: "Path exists but is not a directory",
        };
      }
    } catch (err) {
      // Directory doesn't exist, continue with creation
    }

    // Create the directory
    await fs.mkdir(absolutePath, { recursive });

    // Get directory stats
    const stats = await fs.stat(absolutePath);

    return {
      success: true,
      dirPath: absolutePath,
      created: stats.birthtime,
      alreadyExists: false,
      message: "Directory created successfully",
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
export const createDirectoryTool = {
  description: "Create a new directory, optionally creating parent directories",
  parameters: z.object({
    dirPath: z.string().describe("The path to the directory to create"),
    recursive: z
      .boolean()
      .default(true)
      .describe("Whether to create parent directories if they don't exist"),
  }),
  execute: createDirectory,
};

export default createDirectoryTool;
