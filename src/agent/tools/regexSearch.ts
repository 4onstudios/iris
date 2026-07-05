import fs from "fs/promises";
import path from "path";
import { glob } from "glob";
import { z } from "zod";
import { escapeRegExp } from "../../library/regexEscape";

type RegexSearchParams = {
  pattern: string;
  filePattern?: string;
  cwd?: string;
  caseSensitive?: boolean;
  multiline?: boolean;
  contextLines?: number;
  maxResults?: number;
  description?: string;
  suggestedActions?: string[];
};

type RegexSearchMatch = {
  text: string;
  index: number;
  groups: Array<string | undefined>;
};

type RegexSearchContextLine = {
  lineNumber: number;
  content: string;
};

type RegexSearchResultEntry = {
  file: string;
  absolutePath: string;
  lineNumber: number;
  line: string;
  matches: RegexSearchMatch[];
  contextBefore: RegexSearchContextLine[];
  contextAfter: RegexSearchContextLine[];
};

type RegexSearchResult =
  | {
      success: true;
      pattern: string;
      description: string;
      totalMatches: number;
      results: RegexSearchResultEntry[];
      suggestedActions: string[];
      note?: string;
      metadata: {
        filesSearched: number;
        resultsShown: number;
        truncated: boolean;
      };
    }
  | {
      success: false;
      error: string;
      pattern?: string;
    };

/**
 * Tool for advanced regex search across files with agent recommendations
 */
export async function regexSearch({
  pattern,
  filePattern = "**/*.{js,jsx,ts,tsx,py,java,cpp,c,h,css,html,json,md}",
  cwd = process.cwd(),
  caseSensitive = false,
  multiline = false,
  contextLines = 2,
  maxResults = 50,
  description = "",
  suggestedActions = [],
}: RegexSearchParams): Promise<RegexSearchResult> {
  try {
    // Validate input
    if (!pattern) {
      return {
        success: false,
        error: "Regex pattern is required",
      };
    }

    // Create regex
    let searchRegex;
    let note: string | undefined;
    try {
      const flags = `g${caseSensitive ? "" : "i"}${multiline ? "m" : ""}`;
      searchRegex = new RegExp(pattern, flags);
    } catch (err: unknown) {
      const flags = `g${caseSensitive ? "" : "i"}${multiline ? "m" : ""}`;
      searchRegex = new RegExp(escapeRegExp(pattern), flags);
      note = "Pattern treated as literal text (invalid regex). Use JavaScript regex syntax for regex search.";
    }

    // Find matching files
    const files = await glob(filePattern, {
      cwd,
      absolute: true,
      nodir: true,
      ignore: [
        "**/node_modules/**",
        "**/dist/**",
        "**/build/**",
        "**/.git/**",
        "**/coverage/**",
        "**/.next/**",
        "**/target/**",
      ],
    });

    if (files.length === 0) {
      return {
        success: false,
        error: `No files found matching pattern: ${filePattern}`,
      };
    }

    const results: RegexSearchResultEntry[] = [];
    let totalMatches = 0;

    // Search each file
    for (const file of files) {
      if (totalMatches >= maxResults) {
        break;
      }

      try {
        const content = await fs.readFile(file, "utf8");
        const lines = content.split("\n");
        const relativePath = path.relative(cwd, file);

        // Search line by line
        for (let i = 0; i < lines.length; i++) {
          if (totalMatches >= maxResults) {
            break;
          }

          const line = lines[i];
          const matches = [...line.matchAll(searchRegex)];

          if (matches.length > 0) {
            // Get context lines
            const startContext = Math.max(0, i - contextLines);
            const endContext = Math.min(lines.length - 1, i + contextLines);

            const contextBefore = lines
              .slice(startContext, i)
              .map((l, idx) => ({
                lineNumber: startContext + idx + 1,
                content: l,
              }));

            const contextAfter = lines
              .slice(i + 1, endContext + 1)
              .map((l, idx) => ({
                lineNumber: i + idx + 2,
                content: l,
              }));

            results.push({
              file: relativePath,
              absolutePath: file,
              lineNumber: i + 1,
              line,
              matches: matches.map((m) => ({
                text: m[0],
                index: m.index ?? 0,
                groups: m.slice(1),
              })),
              contextBefore,
              contextAfter,
            });

            totalMatches++;
          }
        }
      } catch (err) {
        void err;
        // Skip files that can't be read (binary, permissions, etc.)
        continue;
      }
    }

    return {
      success: true,
      pattern,
      description,
      totalMatches,
      results,
      suggestedActions,
      ...(note ? { note } : {}),
      metadata: {
        filesSearched: files.length,
        resultsShown: results.length,
        truncated: totalMatches >= maxResults,
      },
    };
  } catch (error) {
    const err = error as Error;
    return {
      success: false,
      error: err.message,
      pattern,
    };
  }
}

// Zod schema for validation
export const regexSearchSchema = z.object({
  pattern: z.string().describe("The regex pattern to search for"),
  filePattern: z
    .string()
    .optional()
    .describe("Glob pattern for files to search"),
  cwd: z.string().optional().describe("Current working directory"),
  caseSensitive: z.boolean().optional().describe("Case sensitive search"),
  multiline: z.boolean().optional().describe("Multiline regex mode"),
  contextLines: z
    .number()
    .optional()
    .describe("Lines of context before/after match"),
  maxResults: z.number().optional().describe("Maximum results to return"),
  description: z
    .string()
    .optional()
    .describe("Human-readable description of the search"),
  suggestedActions: z
    .array(z.string())
    .optional()
    .describe("Suggested actions for the agent"),
});

export const regexSearchTool = {
  name: "regexSearch",
  description:
    "Advanced regex search across files with the ability to recommend patterns and actions to the user. Use this to find complex code patterns, potential issues, or suggest refactoring opportunities.",
  schema: regexSearchSchema,
  execute: regexSearch,
};

export default regexSearchTool;
