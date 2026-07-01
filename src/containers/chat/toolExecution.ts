import type { Dispatch, SetStateAction } from "react";
import { flushSync } from "react-dom";
import { isTauri } from "../../library/tauri";
import { tauriTools, TAURI_LOCAL_TOOLS } from "../../library/tauriTools";
import type { AnyRecord, ChatToolResult } from "./core";

const isDevelopment = process.env.NODE_ENV !== "production";

type ExecuteToolCallsParams<T extends AnyRecord> = {
  toolCalls: AnyRecord[];
  aiResponse: string;
  normalizedThoughtSteps: string[];
  setMessages: Dispatch<SetStateAction<T[]>>;
  workspaceRoot: string | null;
};

export async function executeToolCalls<T extends AnyRecord>({
  toolCalls,
  aiResponse,
  normalizedThoughtSteps,
  setMessages,
  workspaceRoot,
}: ExecuteToolCallsParams<T>): Promise<ChatToolResult[]> {
  const toolResults: ChatToolResult[] = [];

  for (const toolCall of toolCalls) {
    if (!toolCall || !toolCall.name || typeof toolCall.name !== "string") {
      if (isDevelopment) {
        console.error("❌ Invalid tool call structure:", toolCall);
      }
      continue;
    }

    const { name, args } = toolCall;
    console.group(`🔧 Executing Tool: ${name}`);

    if (isDevelopment) {
      console.log("📥 Args:", args);
    } else {
      console.log("📥 Args keys:", Object.keys(args || {}));
    }

    const currentToolStatus = {
      tool: name,
      name,
      args,
      status: "in_progress",
      result: null,
    };

    flushSync(() => {
      setMessages((prev) => {
        const updated = [...prev];
        const lastIdx = updated.length - 1;
        if (lastIdx < 0 || updated[lastIdx].isUserSubmitted) {
          return prev;
        }

        updated[lastIdx] = {
          ...updated[lastIdx],
          message: aiResponse,
          thoughtSteps: normalizedThoughtSteps,
          isComplete: false,
          isLoading: true,
          isStreaming: false,
          toolResults: [...toolResults, currentToolStatus],
        };
        return updated;
      });
    });

    let result;

    if (isDevelopment) {
      console.log("🔍 Tool classification:", {
        name,
        isMcpTool: name.startsWith("mcp_"),
        isTauriMode: isTauri(),
      });
    }

    const shouldExecuteLocally = TAURI_LOCAL_TOOLS.includes(name);
    const localTools = tauriTools as AnyRecord;
    if (shouldExecuteLocally && localTools[name]) {
      console.log("🖥️ Executing tool locally on frontend...");

      const isWebMode =
        (workspaceRoot && workspaceRoot.startsWith("/workspace/")) ||
        (typeof window !== "undefined" && (window as any).directoryHandle);

      const enhancedArgs = {
        ...(args || {}),
        isWebMode,
      } as AnyRecord;

      if (name === "getWorkspaceInfo") {
        if (isDevelopment) {
          console.log("🔧 getWorkspaceInfo - checking workspacePath");
          console.log("  args:", args);
          console.log("  workspaceRoot:", workspaceRoot);
        }

        if (args.workspacePath) {
          const isAbsolutePath =
            args.workspacePath.startsWith("/") ||
            args.workspacePath.match(/^[A-Za-z]:[/\\]/);
          if (isDevelopment) {
            console.log("  isAbsolutePath:", isAbsolutePath);
          }

          if (!isAbsolutePath && workspaceRoot) {
            if (isDevelopment) {
              console.log(
                `🔧 Converting relative path "${args.workspacePath}" to absolute using workspaceRoot: ${workspaceRoot}`,
              );
            }
            enhancedArgs.workspacePath = workspaceRoot;
          } else if (!isAbsolutePath && !workspaceRoot) {
            console.warn("⚠️ Relative path provided but no workspaceRoot available");
          }
        } else if (workspaceRoot) {
          if (isDevelopment) {
            console.log("🔧 No workspacePath provided, using workspaceRoot:", workspaceRoot);
          }
          enhancedArgs.workspacePath = workspaceRoot;
        }
      }

      console.log("🌐 isWebMode:", isWebMode);
      console.log("🚀 Executing:", name);

      result = await localTools[name](enhancedArgs);
      console.log("✅ Tool executed");
      console.log("📤 Result:", result);
    } else {
      console.log("⚠️ Tool not available for local execution:", name);
      result = {
        success: false,
        error: `Tool ${name} is not available for execution in this environment`,
      };
    }

    toolResults.push({
      tool: name,
      name,
      args,
      status: result?.success === false ? "failed" : "completed",
      result,
    });

    flushSync(() => {
      setMessages((prev) => {
        const updated = [...prev];
        const lastIdx = updated.length - 1;
        if (lastIdx < 0 || updated[lastIdx].isUserSubmitted) {
          return prev;
        }

        updated[lastIdx] = {
          ...updated[lastIdx],
          message: aiResponse,
          thoughtSteps: normalizedThoughtSteps,
          isComplete: false,
          isLoading: true,
          isStreaming: false,
          toolResults: [...toolResults],
        };
        return updated;
      });
    });

    console.groupEnd();
  }

  return toolResults;
}
