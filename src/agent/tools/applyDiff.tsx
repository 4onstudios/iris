import path from "path";
import { z } from "zod";

type ApplyDiffParams = {
  filePath: string;
  patch: string;
};

type ParsedChange = {
  type: "add" | "remove";
  line: number;
  content: string;
};

type ApplyDiffResult = {
  success: false;
  error: string;
  patch?: string;
  filePath?: string;
  parsedChanges?: number;
  suggestion?: string;
};

/**
 * Tool for applying unified diff patches to files
 * @param {Object} params - The parameters for applying a diff
 * @param {string} params.filePath - The path to the file to patch
 * @param {string} params.patch - The unified diff patch to apply
 * @returns {Promise<Object>} Object containing success status and patch info or error
 */
export async function applyDiff({
  filePath,
  patch,
}: ApplyDiffParams): Promise<ApplyDiffResult> {
  try {
    // Note: This is a simplified implementation
    // For production use, consider using a library like 'diff' or 'patch'

    if (!filePath || !patch) {
      return {
        success: false,
        error: "Both filePath and patch are required",
      };
    }

    const absolutePath = path.resolve(filePath);

    // Parse the patch
    const lines = patch.split("\n");
    const changes: ParsedChange[] = [];

    let currentLine = 0;
    for (const line of lines) {
      if (line.startsWith("@@")) {
        // Parse hunk header: @@ -old_start,old_count +new_start,new_count @@
        const match = line.match(/@@ -(\d+),?(\d*) \+(\d+),?(\d*) @@/);
        if (match) {
          currentLine = parseInt(match[3]);
        }
      } else if (line.startsWith("+")) {
        changes.push({
          type: "add",
          line: currentLine++,
          content: line.slice(1),
        });
      } else if (line.startsWith("-")) {
        changes.push({
          type: "remove",
          line: currentLine,
          content: line.slice(1),
        });
      } else if (line.startsWith(" ")) {
        currentLine++;
      }
    }

    return {
      success: false,
      error:
        "Diff application is not yet fully implemented. Use editFile tool instead for precise edits.",
      patch,
      filePath: absolutePath,
      parsedChanges: changes.length,
      suggestion:
        "Use editFile with oldContent/newContent for reliable file modifications",
    };
  } catch (error) {
    const err = error as Error;
    return {
      success: false,
      error: err.message,
    };
  }
}

/**
 * Tool metadata for agent system
 */
export const applyDiffTool = {
  description:
    "Apply a unified diff patch to a file (Note: Use editFile for reliable edits)",
  parameters: z.object({
    filePath: z.string().describe("The path to the file to patch"),
    patch: z.string().describe("The unified diff patch to apply"),
  }),
  execute: applyDiff,
};

export default applyDiffTool;
