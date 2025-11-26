import fs from "fs/promises";
import path from "path";
import { z } from "zod";
/**
 * Tool for reading file contents
 * @param {Object} params - The parameters for reading a file
 * @param {string} params.filePath - The path to the file to read
 * @param {string} [params.encoding='utf8'] - The encoding to use when reading the file
 * @returns {Promise<Object>} Object containing success status and file content or error
 */
export async function readFile({ filePath, encoding = "utf8" }) {
  try {
    // Validate input
    if (!filePath) {
      return {
        success: false,
        error: "File path is required",
      };
    }

    // Get workspace root from environment or use current directory
    const workspaceRoot = process.cwd();

    // If path is already absolute, use it; otherwise resolve from workspace root
    const absolutePath = path.isAbsolute(filePath)
      ? filePath
      : path.join(workspaceRoot, filePath);

    // Check if file exists
    try {
      await fs.access(absolutePath, fs.constants.R_OK);
    } catch (err) {
      return {
        success: false,
        error: `File not found or not readable: ${filePath}`,
        attemptedPath: absolutePath,
      };
    }

    // Get file stats
    const stats = await fs.stat(absolutePath);

    if (!stats.isFile()) {
      return {
        success: false,
        error: `Path is not a file: ${filePath}`,
      };
    }

    // Read file content
    const content = await fs.readFile(absolutePath, encoding);

    return {
      success: true,
      filePath: absolutePath,
      content,
      size: stats.size,
      lastModified: stats.mtime,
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
export const readFileTool = {
  description: "Read the contents of a file from the file system",
  parameters: z.object({
    filePath: z
      .string()
      .describe("The path to the file to read (can be relative or absolute)"),
    encoding: z
      .enum(["utf8", "ascii", "base64", "binary", "hex"])
      .default("utf8")
      .describe("The encoding to use when reading the file"),
  }),
  execute: readFile,
};

export default readFileTool;
