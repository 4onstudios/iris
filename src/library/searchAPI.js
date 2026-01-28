import { isTauri } from "./tauri";

export async function searchWorkspace({
  query,
  caseSensitive,
  wholeWord,
  useRegex,
}) {
  console.log("🔍 searchWorkspace called:", { query, isTauri: isTauri() });

  if (isTauri()) {
    const workspaceRoot =
      window.workspaceRoot || localStorage.getItem("tauriDirectoryPath");
    console.log("📁 workspaceRoot:", workspaceRoot);

    if (!workspaceRoot) {
      console.warn("❌ No workspace root - please open a folder first");
      return { success: false, results: [] };
    }

    try {
      const { invoke } = await import("@tauri-apps/api");
      console.log("🚀 Invoking search_files...");

      const result = await invoke("search_files", {
        searchText: query,
        cwd: workspaceRoot,
        caseSensitive,
        regex: useRegex,
        wholeWord,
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
      };
    } catch (err) {
      console.error("❌ Tauri search error:", err);
      return { success: false, results: [] };
    }
  } else {
    // Web fallback - search open files only
    const fileContents = window.fileContentsCache || {};
    console.log("🌐 Web search - files:", Object.keys(fileContents));
    const results = [];

    Object.entries(fileContents).forEach(([filePath, content]) => {
      if (!content || typeof content !== "string") return;

      const matches = [];
      const lines = content.split("\n");

      lines.forEach((line, index) => {
        let searchText = query;
        let lineText = line;

        if (!caseSensitive) {
          searchText = searchText.toLowerCase();
          lineText = lineText.toLowerCase();
        }

        let found = false;
        if (useRegex) {
          try {
            const regex = new RegExp(query, caseSensitive ? "g" : "gi");
            found = regex.test(line);
          } catch (e) {
            found = lineText.includes(searchText);
          }
        } else if (wholeWord) {
          const regex = new RegExp(
            `\\b${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
            caseSensitive ? "g" : "gi",
          );
          found = regex.test(line);
        } else {
          found = lineText.includes(searchText);
        }

        if (found) {
          matches.push({ line: index + 1, content: line.trim() || line });
        }
      });

      if (matches.length > 0) {
        results.push({ file: filePath, matches });
      }
    });

    console.log("✅ Web search results:", results.length, "files");
    return { success: true, results };
  }
}
