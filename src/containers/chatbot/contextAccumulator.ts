import type { ContextStore } from "../../agent/utils/contextStore";
import type { AnyRecord, ChatToolResult } from "./core";
import { UNKNOWN_FILE_PATH } from "./core";

export const accumulateContextFromToolResults = (
  contextStore: ContextStore | null,
  toolResults: ChatToolResult[],
): void => {
  if (!contextStore) {
    return;
  }

  for (const tr of toolResults) {
    const { tool, result } = tr;

    if (tool === "searchFiles" && result?.files?.length > 0) {
      const fileList = (result?.files || [])
        .map((f: AnyRecord) => f.path)
        .join(", ");
      contextStore.add(
        `discovered_files_${tool}`,
        `Found ${(result?.files || []).length} files: ${fileList}`,
        { tool, timestamp: Date.now() },
      );
    }

    if (tool === "getWorkspaceInfo" && result?.tree) {
      contextStore.add("workspace_structure", JSON.stringify(result.tree), {
        tool,
        timestamp: Date.now(),
      });
    }

    if (tool === "readFile" && result?.content) {
      const filePath = tr.args?.filePath || UNKNOWN_FILE_PATH;
      if (/package\.json|tsconfig|webpack|vite|\.config\./i.test(filePath)) {
        contextStore.add(
          `file_${filePath.replace(/[^a-zA-Z0-9]/g, "_")}`,
          result.content.substring(0, 5000),
          { tool, filePath, timestamp: Date.now() },
        );
      }
    }

    if (tool === "getSymbolsLSP" && result?.symbols) {
      const filePath = tr.args?.filePath || UNKNOWN_FILE_PATH;
      contextStore.add(
        `symbols_${filePath.replace(/[^a-zA-Z0-9]/g, "_")}`,
        JSON.stringify(result.symbols),
        { tool, filePath, timestamp: Date.now() },
      );
    }
  }

  if (contextStore.size() > 0) {
    console.log(`📦 Context store now has ${contextStore.size()} entries`);
  }
};
