import { isTauri } from "./tauri";
import { tauriImport } from "./tauriImport";
import { getWorkspaceRoot } from "./workspaceIdentity";
import { escapeRegExp } from "./regexEscape";

const DEFAULT_MAX_RESULTS = 2000;

type SearchWorkspaceParams = {
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  useRegex: boolean;
  fileContents?: Record<string, string>;
  maxResults?: number;
};

type TauriSearchMatch = {
  lineNumber: number;
  line: string;
};

type TauriSearchResult = {
  relativePath: string;
  matches: TauriSearchMatch[];
};

type TauriSearchResponse = {
  results: TauriSearchResult[];
};

export async function searchWorkspace({
  query,
  caseSensitive,
  wholeWord,
  useRegex,
  fileContents,
  maxResults = DEFAULT_MAX_RESULTS,
}: SearchWorkspaceParams) {
  console.log("🔍 searchWorkspace called:", { query, isTauri: isTauri() });

  // Validate regex if useRegex is enabled
  let regexError = null;
  if (useRegex) {
    try {
      new RegExp(query, caseSensitive ? "g" : "gi");
    } catch (e) {
      regexError = e instanceof Error ? e.message : String(e);
      console.warn("⚠️ Invalid regex pattern:", regexError);
    }
  }

  if (regexError) {
    return { success: false, results: [], regexError };
  }

  if (isTauri()) {
    // Note: Tauri backend will validate regex and handle invalid patterns gracefully
    // We don't pre-validate here to allow fallback behavior on the backend
    const workspaceRoot = getWorkspaceRoot();
    console.log("📁 workspaceRoot:", workspaceRoot);

    if (!workspaceRoot) {
      console.warn("❌ No workspace root - please open a folder first");
      return { success: false, results: [] };
    }

    try {
      const { invoke } = (await tauriImport("@tauri-apps/api")) as {
        invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
      };
      console.log("🚀 Invoking search_files...");

      const result = await invoke<TauriSearchResponse>("search_files", {
        searchText: query,
        cwd: workspaceRoot,
        caseSensitive,
        regex: useRegex,
        wholeWord,
        maxResults,
      });

      console.log("✅ Tauri search result:", result);

      return {
        success: true,
        results: result.results.map((r) => ({
          file: r.relativePath,
          matches: r.matches.map((m) => ({
            line: m.lineNumber,
            content: m.line,
          })),
        })),
        regexError, // Include any pre-validation errors for consistency with web mode
      };
    } catch (err) {
      console.error("❌ Tauri search error:", err);
      return {
        success: false,
        results: [],
        searchError: err instanceof Error ? err.message : String(err),
      };
    }
  } else {
    // Web fallback - search open files only
    const contents = fileContents || {};
    console.log("🌐 Web search - files:", Object.keys(contents));
    const results: { file: string; matches: { line: number; content: string }[] }[] = [];

    // Pre-compile regex patterns outside the file loop for better performance
    let compiledRegex = null;
    let compiledWholeWordRegex = null;

    if (useRegex) {
      try {
        compiledRegex = new RegExp(query, caseSensitive ? "g" : "gi");
      } catch (e) {
        // Invalid regex - will fall back to substring matching
      }
    }

    if (wholeWord && !useRegex) {
      compiledWholeWordRegex = new RegExp(
        `\\b${escapeRegExp(query)}\\b`,
        caseSensitive ? "g" : "gi",
      );
    }

    Object.entries(contents).forEach(([filePath, content]) => {
      if (!content || typeof content !== "string") return;

      const matches: { line: number; content: string }[] = [];
      const lines = content.split("\n");

      lines.forEach((line, index) => {
        let found = false;
        if (useRegex && compiledRegex) {
          // Reset lastIndex for global flag
          compiledRegex.lastIndex = 0;
          found = compiledRegex.test(line);
        } else if (wholeWord && compiledWholeWordRegex) {
          compiledWholeWordRegex.lastIndex = 0;
          found = compiledWholeWordRegex.test(line);
        } else {
          // Substring matching - only lowercase when needed for case-insensitive matching
          let searchText = query;
          let lineText = line;

          if (!caseSensitive) {
            searchText = searchText.toLowerCase();
            lineText = lineText.toLowerCase();
          }

          found = lineText.includes(searchText);
        }

        if (found) {
          // Preserve original line content (including indentation) for consistent behavior with Rust backend
          matches.push({ line: index + 1, content: line });
        }
      });

      if (matches.length > 0) {
        results.push({ file: filePath, matches });
      }
    });

    console.log("✅ Web search results:", results.length, "files");
    return { success: true, results, regexError };
  }
}
