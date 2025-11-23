import fs from "fs/promises";
import path from "path";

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

    // Resolve to absolute path
    const absolutePath = path.resolve(filePath);

    // Check if file exists
    try {
      await fs.access(absolutePath, fs.constants.R_OK);
    } catch (err) {
      return {
        success: false,
        error: `File not found or not readable: ${filePath}`,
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
  name: "readFile",
  description: "Read the contents of a file from the file system",
  parameters: {
    type: "object",
    properties: {
      filePath: {
        type: "string",
        description:
          "The path to the file to read (can be relative or absolute)",
      },
      encoding: {
        type: "string",
        description: "The encoding to use when reading the file",
        default: "utf8",
        enum: ["utf8", "ascii", "base64", "binary", "hex"],
      },
    },
    required: ["filePath"],
  },
  execute: readFile,
};

export default readFileTool;
