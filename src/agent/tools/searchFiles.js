import fs from "fs/promises";
import path from "path";
import { glob } from "glob";

/**
 * Tool for searching files and reading specific line ranges
 * @param {Object} params - The parameters for searching files
 * @param {string} [params.pattern] - Glob pattern to search for files
 * @param {string} [params.filePath] - Specific file path to read (alternative to pattern)
 * @param {number} [params.startLine] - Starting line number (1-indexed)
 * @param {number} [params.endLine] - Ending line number (1-indexed)
 * @param {string} [params.cwd] - Current working directory for search
 * @param {string} [params.encoding='utf8'] - The encoding to use when reading the file
 * @returns {Promise<Object>} Object containing success status and search results or file content
 */
export async function searchFiles({
  pattern,
  filePath,
  startLine,
  endLine,
  cwd = process.cwd(),
  encoding = "utf8",
}) {
  try {
    // If filePath is provided, read that specific file
    if (filePath) {
      const absolutePath = path.resolve(cwd, filePath);

      // Check if file exists
      try {
        await fs.access(absolutePath, fs.constants.R_OK);
      } catch (err) {
        return {
          success: false,
          error: `File not found or not readable: ${filePath}`,
        };
      }

      // Read file content
      const content = await fs.readFile(absolutePath, encoding);
      const lines = content.split("\n");

      // Get stats
      const stats = await fs.stat(absolutePath);

      // If line range is specified, extract those lines
      if (startLine !== undefined || endLine !== undefined) {
        const start = Math.max(1, startLine || 1) - 1; // Convert to 0-indexed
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
          size: stats.size,
          lastModified: stats.mtime,
        };
      }

      // Return entire file if no line range specified
      return {
        success: true,
        filePath: absolutePath,
        totalLines: lines.length,
        content,
        lines,
        size: stats.size,
        lastModified: stats.mtime,
      };
    }

    // If pattern is provided, search for matching files
    if (pattern) {
      const files = await glob(pattern, {
        cwd,
        absolute: true,
        nodir: true,
        ignore: [
          "**/node_modules/**",
          "**/dist/**",
          "**/build/**",
          "**/.git/**",
        ],
      });

      if (files.length === 0) {
        return {
          success: true,
          message: "No files found matching the pattern",
          pattern,
          files: [],
        };
      }

      // Get file details
      const fileDetails = await Promise.all(
        files.map(async (file) => {
          try {
            const stats = await fs.stat(file);
            return {
              path: file,
              relativePath: path.relative(cwd, file),
              size: stats.size,
              lastModified: stats.mtime,
            };
          } catch (err) {
            return null;
          }
        })
      );

      return {
        success: true,
        pattern,
        count: files.length,
        files: fileDetails.filter(Boolean),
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
}

/**
 * Tool metadata for agent system
 */
export const searchFilesTool = {
  name: "searchFiles",
  description:
    "Search for files using glob patterns or read specific line ranges from a file",
  parameters: {
    type: "object",
    properties: {
      pattern: {
        type: "string",
        description:
          'Glob pattern to search for files (e.g., "**/*.js", "src/**/*.json")',
      },
      filePath: {
        type: "string",
        description: "Specific file path to read (alternative to pattern)",
      },
      startLine: {
        type: "number",
        description: "Starting line number to read (1-indexed, inclusive)",
      },
      endLine: {
        type: "number",
        description: "Ending line number to read (1-indexed, inclusive)",
      },
      cwd: {
        type: "string",
        description: "Current working directory for search",
        default: process.cwd(),
      },
      encoding: {
        type: "string",
        description: "The encoding to use when reading the file",
        default: "utf8",
        enum: ["utf8", "ascii", "base64", "binary", "hex"],
      },
    },
    oneOf: [{ required: ["pattern"] }, { required: ["filePath"] }],
  },
  execute: searchFiles,
};

export default searchFilesTool;
