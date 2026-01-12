import fs from "fs/promises";
import path from "path";
import { z } from "zod";
import { diffLines } from "diff";

/**
 * Generate a unified diff string from old and new content
 */
function generateDiff(oldContent, newContent, filePath) {
  const changes = diffLines(oldContent, newContent);
  let diff = `--- a/${path.basename(filePath)}\n+++ b/${path.basename(
    filePath
  )}\n`;

  changes.forEach((part) => {
    const lines = part.value
      .split("\n")
      .filter((line, idx, arr) => idx < arr.length - 1 || line !== "");

    if (part.added) {
      lines.forEach((line) => {
        diff += `+${line}\n`;
      });
    } else if (part.removed) {
      lines.forEach((line) => {
        diff += `-${line}\n`;
      });
    } else {
      lines.forEach((line) => {
        diff += ` ${line}\n`;
      });
    }
  });

  return diff;
}

/**
 * Tool for writing content to files
 * @param {Object} params - The parameters for writing a file
 * @param {string} params.filePath - The path to the file to write
 * @param {string} params.content - The content to write to the file
 * @param {string} [params.encoding='utf8'] - The encoding to use when writing the file
 * @param {boolean} [params.createDirectories=true] - Whether to create parent directories if they don't exist
 * @returns {Promise<Object>} Object containing success status and file info or error
 */
export async function writeFile({
  filePath,
  content,
  encoding = "utf8",
  createDirectories = true,
}) {
  try {
    // Validate input
    if (!filePath) {
      return {
        success: false,
        error: "File path is required",
      };
    }

    if (content === undefined || content === null) {
      return {
        success: false,
        error: "Content is required",
      };
    }

    // Resolve to absolute path
    const absolutePath = path.resolve(filePath);

    // Try to read existing content for diff (may not exist for new files)
    let oldContent = "";
    try {
      oldContent = await fs.readFile(absolutePath, encoding);
    } catch {
      // File doesn't exist yet - that's fine
    }

    // Create parent directories if needed
    if (createDirectories) {
      const dir = path.dirname(absolutePath);
      await fs.mkdir(dir, { recursive: true });
    }

    // Write file content
    await fs.writeFile(absolutePath, content, encoding);

    // Get file stats
    const stats = await fs.stat(absolutePath);

    // Count lines for display
    const oldLineCount = oldContent ? oldContent.split("\n").length : 0;
    const newLineCount = content.split("\n").length;
    const linesAdded = Math.max(0, newLineCount - oldLineCount);
    const linesRemoved = Math.max(0, oldLineCount - newLineCount);

    // Generate diff for UI display
    const diff = generateDiff(oldContent, content, absolutePath);

    return {
      success: true,
      filePath: absolutePath,
      size: stats.size,
      created: stats.birthtime,
      modified: stats.mtime,
      linesAdded,
      linesRemoved,
      diff,
      oldContent,
      newContent: content,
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
export const writeFileTool = {
  description: "Write content to a file, creating it if it doesn't exist",
  parameters: z.object({
    filePath: z
      .string()
      .describe("The path to the file to write (can be relative or absolute)"),
    content: z.string().describe("The content to write to the file"),
    encoding: z
      .enum(["utf8", "ascii", "base64", "binary", "hex"])
      .default("utf8")
      .describe("The encoding to use when writing the file"),
    createDirectories: z
      .boolean()
      .default(true)
      .describe("Whether to create parent directories if they don't exist"),
  }),
  execute: writeFile,
};

export default writeFileTool;
