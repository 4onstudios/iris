import React, { useState, useRef, useEffect, useCallback } from "react";

import withAuth from "../auth/withAuth";
import TextField from "./TextField";
import ChatMessage from "./ChatMessage";
import axios from "axios";
import ModelSelector from "../components/ModelSelector";
import ContextPanel from "../components/ContextPanel";
import Button from "../components/Button";
import { useWorkspace } from "../contexts/WorkspaceContext";

import { Send, AiAgent } from "../components/icons";
import WelcomeBackdrop from "../components/WelcomeBackdrop";

import "../styles/ChatBot.css";
import { isTauri } from "../library/tauri";
import { tauriTools, TAURI_LOCAL_TOOLS } from "../library/tauriTools";
import { tauriImport } from "../library/tauriImport";
// Only enable verbose logging in development mode
const isDevelopment = process.env.NODE_ENV !== "production";

const ChatBot = ({ auth, isExpanded }) => {
  const { workspaceRoot, workspaceName, currentFile } = useWorkspace();

  // Debug: Log whenever currentFile changes (dev only)
  if (isDevelopment) {
    console.log("🎯 ChatBot render - currentFile:", currentFile?.path);
  }

  const [messages, setMessages] = useState(() => {
    // Load conversation history from localStorage on mount (like VS Code)
    if (typeof window !== "undefined") {
      try {
        const savedMessages = localStorage.getItem("iris_conversation_history");
        if (savedMessages) {
          const parsed = JSON.parse(savedMessages);
          if (Array.isArray(parsed) && parsed.length > 0) {
            console.log(
              "📂 Restored conversation history:",
              parsed.length,
              "messages"
            );
            return parsed;
          }
        }
      } catch (error) {
        console.error("Failed to load conversation history:", error);
      }
    }
    return [];
  });

  const [responseFinished, setResponseFinished] = useState(false);
  const [selectedModel, setSelectedModel] = useState("gpt-4o");
  const [filesInContext, setFilesInContext] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const abortControllerRef = useRef(null);
  const messagesEnd = useRef(null);

  // Save conversation history to localStorage whenever messages change (like VS Code)
  useEffect(() => {
    if (messages.length > 0) {
      try {
        // Only save non-loading messages to avoid saving incomplete states
        const messagesToSave = messages.filter((m) => !m.isLoading);
        localStorage.setItem(
          "iris_conversation_history",
          JSON.stringify(messagesToSave)
        );
      } catch (error) {
        console.error("Failed to save conversation history:", error);
      }
    }
  }, [messages]);

  // Auto-add current file to context when it changes
  // Auto-add current file to context when it changes
  useEffect(() => {
    if (isDevelopment) {
      console.log("🤖 ChatBot useEffect triggered");
      console.log("   - currentFile:", currentFile?.path);
    }

    if (currentFile && currentFile.path) {
      setFilesInContext((prev) => {
        const existingIndex = prev.findIndex(
          (f) => f.path === currentFile.path
        );

        let newFiles = [...prev];

        // Remove other auto-added files
        newFiles = newFiles.filter(
          (f) => !f.isAuto || f.path === currentFile.path
        );

        if (existingIndex !== -1) {
          const existingFile = prev[existingIndex];

          // Check if we need to update cursor info
          if (
            existingFile.cursorInfo?.line !== currentFile.cursorInfo?.line ||
            existingFile.cursorInfo?.col !== currentFile.cursorInfo?.col ||
            existingFile.cursorInfo?.startLine !==
              currentFile.cursorInfo?.startLine ||
            existingFile.cursorInfo?.endLine !== currentFile.cursorInfo?.endLine
          ) {
            if (isDevelopment) {
              console.log("📝 Updating cursor info for:", currentFile.path);
            }
            // We need to find the index in the filtered list (newFiles)
            const newIndex = newFiles.findIndex(
              (f) => f.path === currentFile.path
            );
            if (newIndex !== -1) {
              newFiles[newIndex] = {
                ...newFiles[newIndex],
                cursorInfo: currentFile.cursorInfo,
              };
            }
          }
          return newFiles;
        } else {
          // File does not exist - add it as auto
          if (isDevelopment) {
            console.log(
              "📌 Auto-adding current file to context (auto):",
              currentFile.path
            );
          }
          return [{ ...currentFile, isAuto: true }, ...newFiles];
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentFile?.path,
    currentFile?.cursorInfo?.line,
    currentFile?.cursorInfo?.col,
    currentFile?.cursorInfo?.startLine,
    currentFile?.cursorInfo?.endLine,
  ]);

  const scrollToBottom = () => {
    if (messagesEnd.current) {
      messagesEnd.current.scrollIntoView({ behavior: "smooth" });
    }
  };

  // Simulate streaming by progressively displaying text character by character
  const simulateStreaming = async (text, newMessages, setMessages) => {
    const chars = text.split("");
    const chunkSize = 5; // Display 5 characters at a time for smoother appearance
    const delayMs = 15; // Shorter delay for more natural feel

    let displayedText = "";

    for (let i = 0; i < chars.length; i += chunkSize) {
      const chunk = chars.slice(i, i + chunkSize).join("");
      displayedText += chunk;

      setMessages([
        ...newMessages.slice(0, newMessages.length - 1),
        {
          message: displayedText + (i + chunkSize < chars.length ? "▋" : ""), // Add cursor while streaming
          isUserSubmitted: false,
          isComplete: false,
          isLoading: true,
          isStreaming: true,
        },
      ]);

      // Small delay to create typing effect
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    // Final update without cursor
    setMessages([
      ...newMessages.slice(0, newMessages.length - 1),
      {
        message: text,
        isUserSubmitted: false,
        isComplete: false,
        isLoading: false,
        isStreaming: false,
      },
    ]);
  };

  // Add this function to handle iterative AI conversations with tool execution
  const handleAIConversationWithTools = async (
    initialMessage,
    modelId,
    filesInContext,
    workspaceRoot,
    workspaceStructure,
    abortSignal,
    setMessages,
    newMessages
  ) => {
    console.group("🤖 AI Conversation with Tool Execution");

    // Build conversation history from existing messages state
    // This maintains context across multiple user interactions (like VS Code)
    let conversationMessages = [];

    // Extract conversation history from messages state
    // Skip the last message (current loading placeholder) and the new user message
    const existingMessages = newMessages.slice(0, -2);
    for (const msg of existingMessages) {
      if (msg.isUserSubmitted) {
        conversationMessages.push({
          role: "user",
          content: msg.message,
        });
      } else if (!msg.isLoading && msg.message) {
        // Add assistant responses (skip loading placeholders)
        conversationMessages.push({
          role: "assistant",
          content: msg.message,
          toolCalls: msg.toolCalls || [],
        });
      }
    }

    // Add the current user message
    conversationMessages.push({
      role: "user",
      content: initialMessage,
    });

    if (isDevelopment) {
      console.log("📜 Conversation history:", {
        totalMessages: conversationMessages.length,
        userMessages: conversationMessages.filter((m) => m.role === "user")
          .length,
        assistantMessages: conversationMessages.filter(
          (m) => m.role === "assistant"
        ).length,
      });
    }

    let continueLoop = true;
    let iterationCount = 0;
    const maxIterations = 10; // Reasonable limit to prevent infinite loops
    let toolResultIterations = 0; // Track iterations after tool results

    while (continueLoop && iterationCount < maxIterations) {
      iterationCount++;
      console.log(`\n🔄 Iteration ${iterationCount}/${maxIterations}`);
      console.log("📤 Sending request to /api/agent/chat");

      // Only log sensitive payload details in development
      if (isDevelopment) {
        console.log("📋 Request payload:", {
          message:
            conversationMessages[conversationMessages.length - 1].content,
          conversationHistory: conversationMessages,
          modelId,
          filesInContext: filesInContext?.length || 0,
          workspaceRoot,
          isTauri: isTauri(),
        });
      } else {
        // In production, only log non-sensitive metadata
        console.log("📋 Request metadata:", {
          messageLength:
            conversationMessages[conversationMessages.length - 1].content
              ?.length,
          historyCount: conversationMessages.length,
          modelId,
          filesCount: filesInContext?.length || 0,
          isTauri: isTauri(),
        });
      }

      try {
        // Streaming disabled for now - use standard axios request
        const response = await axios.post(
          "/api/agent/chat",
          {
            message:
              conversationMessages[conversationMessages.length - 1].content,
            conversationHistory: conversationMessages,
            modelId,
            filesInContext,
            workspaceRoot,
            workspaceStructure,
            isTauri: isTauri(),
          },
          {
            signal: abortSignal,
            timeout: 5 * 60 * 1000, // 5 minutes timeout for long-running operations
          }
        );

        if (isDevelopment) {
          console.log("📥 Raw API Response:", {
            status: response.status,
            success: response.data.success,
            hasResponse: !!response.data.response,
            hasToolCalls: !!response.data.toolCalls,
            toolCallsLength: response.data.toolCalls?.length || 0,
            fullData: response.data,
          });
        } else {
          console.log("📥 API Response:", {
            status: response.status,
            success: response.data.success,
            hasToolCalls: !!response.data.toolCalls,
            toolCallsLength: response.data.toolCalls?.length || 0,
          });
        }

        if (!response.data.success) {
          console.error("❌ API call failed:", response.data.error);
          return {
            success: false,
            error: response.data.error || "Unknown error",
          };
        }

        const aiResponse = response.data.response;
        const toolCalls = response.data.toolCalls || [];

        console.log("💬 AI Response:", aiResponse?.substring(0, 100) + "...");
        console.log("🔧 Tool Calls Count:", toolCalls?.length || 0);
        console.log("🔧 Tool Calls Details:", toolCalls);

        // Warn if too many tool calls in single response
        if (toolCalls && toolCalls.length > 8) {
          console.warn(
            "⚠️ AI requested",
            toolCalls.length,
            "tools - this may indicate looping"
          );
        }

        // ✨ Simulate streaming by displaying text progressively
        await simulateStreaming(aiResponse, newMessages, setMessages);

        // If no tool calls, we're done
        if (!toolCalls || toolCalls.length === 0) {
          console.log("✅ No tool calls - conversation complete");
          // Add assistant response to history
          conversationMessages.push({
            role: "assistant",
            content: aiResponse,
            toolCalls: [],
          });

          continueLoop = false;
          console.groupEnd();
          return {
            success: true,
            response: aiResponse,
            conversationHistory: conversationMessages,
          };
        }

        // Check if we just processed tool results in previous iteration
        // If the last message was tool results and AI responds with more tools, FORCE STOP
        const previousMessage =
          conversationMessages[conversationMessages.length - 1];
        if (
          previousMessage &&
          previousMessage.role === "user" &&
          previousMessage.content.includes("Tool execution results:")
        ) {
          toolResultIterations++;
          console.warn(
            `⚠️ AI requested more tools after seeing results (iteration ${toolResultIterations} after results)`
          );

          // STRICT: Only allow ONE more iteration after tool results, then FORCE STOP
          if (toolResultIterations >= 1) {
            console.warn(
              "🛑 FORCING STOP - AI tried to loop after tool results. Returning current response."
            );

            // Add the assistant response even though it has tool calls
            conversationMessages.push({
              role: "assistant",
              content:
                aiResponse || "Tools executed. Please check results above.",
              toolCalls: [],
            });

            continueLoop = false;
            console.groupEnd();
            return {
              success: true,
              response:
                aiResponse ||
                "Tool execution completed. Check results above for details.",
              conversationHistory: conversationMessages,
            };
          }
        } else {
          // Reset counter if we're not in tool result loop
          toolResultIterations = 0;
        }

        // Add assistant response with tool calls to history (before execution)
        conversationMessages.push({
          role: "assistant",
          content: aiResponse,
          toolCalls: toolCalls,
        });

        // Execute tool calls
        const toolResults = [];

        for (const toolCall of toolCalls) {
          // ✅ Validate tool call structure
          if (
            !toolCall ||
            !toolCall.name ||
            typeof toolCall.name !== "string"
          ) {
            if (isDevelopment) {
              console.error("❌ Invalid tool call structure:", toolCall);
            }
            continue; // Skip invalid tool calls
          }

          const { name, args } = toolCall;
          console.group(`🔧 Executing Tool: ${name}`);

          // Only log sensitive args in development
          if (isDevelopment) {
            console.log("📥 Args:", args);
          } else {
            console.log("📥 Args keys:", Object.keys(args || {}));
          }

          // Show tool execution status in real-time
          const currentToolStatus = {
            tool: name,
            name: name,
            args,
            result: null, // Not completed yet
          };

          setMessages([
            ...newMessages.slice(0, newMessages.length - 1),
            {
              message: aiResponse,
              isUserSubmitted: false,
              isComplete: false,
              isLoading: true,
              toolResults: [...toolResults, currentToolStatus],
            },
          ]);

          let result;

          // Check if this is a tool that should be executed locally
          // In web mode OR Tauri mode, certain tools must run on the frontend
          const shouldExecuteLocally = TAURI_LOCAL_TOOLS.includes(name);

          if (shouldExecuteLocally && tauriTools[name]) {
            console.log("🖥️ Executing tool locally on frontend...");

            // Determine if we're in web mode (File System Access API)
            // Web mode is when workspace uses /workspace/ path OR has directoryHandle
            const isWebMode =
              (workspaceRoot && workspaceRoot.startsWith("/workspace/")) ||
              (typeof window !== "undefined" && window.directoryHandle);

            // Add isWebMode flag and workspaceRoot for tools that need it
            const enhancedArgs = {
              ...(args || {}),
              isWebMode,
            };

            // For getWorkspaceInfo, override workspacePath if not absolute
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
                      `🔧 Converting relative path "${args.workspacePath}" to absolute using workspaceRoot: ${workspaceRoot}`
                    );
                  }
                  enhancedArgs.workspacePath = workspaceRoot;
                } else if (!isAbsolutePath && !workspaceRoot) {
                  console.warn(
                    "⚠️ Relative path provided but no workspaceRoot available"
                  );
                }
              } else if (workspaceRoot) {
                // If no workspacePath provided at all, use workspaceRoot
                if (isDevelopment) {
                  console.log(
                    "🔧 No workspacePath provided, using workspaceRoot:",
                    workspaceRoot
                  );
                }
                enhancedArgs.workspacePath = workspaceRoot;
              }
            }

            console.log("🌐 isWebMode:", isWebMode);
            console.log("🚀 Executing:", name);

            result = await tauriTools[name](enhancedArgs);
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
            name: name,
            args,
            result,
          });

          console.groupEnd();
        }

        // Update UI to show tool execution
        setMessages([
          ...newMessages.slice(0, newMessages.length - 1),
          {
            message: `${aiResponse}\n\n_Executing ${toolResults.length} tool(s)..._`,
            isUserSubmitted: false,
            isComplete: false,
            isLoading: true,
            toolResults,
          },
        ]);

        // Add tool results to conversation
        const toolResultsMessage = toolResults
          .map(
            (tr) =>
              `Tool: ${tr.tool}\nResult: ${JSON.stringify(tr.result, null, 2)}`
          )
          .join("\n\n");

        conversationMessages.push({
          role: "user",
          content: `Tool execution results:\n\n${toolResultsMessage}`,
        });

        // Update the assistant message with tool results (for UI display)
        const lastAssistantIndex = conversationMessages.length - 2; // The assistant message we just added
        if (conversationMessages[lastAssistantIndex]?.role === "assistant") {
          conversationMessages[lastAssistantIndex].toolCalls = toolCalls.map(
            (tc, index) => ({
              ...tc,
              result: toolResults[index]?.result || null,
            })
          );
        }

        // Check if we should continue based on tool results
        const allToolsFailed = toolResults.every((tr) => !tr.result?.success);
        if (allToolsFailed) {
          console.warn("⚠️ All tools failed - stopping conversation");
          break;
        }

        console.log("🔄 Continuing conversation with tool results...");
      } catch (error) {
        console.error("❌ Error in conversation loop:", error);
        console.error("🔍 Error details:");
        console.error("  - error.message:", error.message);
        console.error("  - error.stack:", error.stack);
        console.error("  - error.response:", error.response?.data);
        console.groupEnd();
        return {
          success: false,
          error: error.message,
        };
      }
    }

    if (iterationCount >= maxIterations) {
      console.warn("⚠️ Max iterations reached - stopping conversation");

      // Find the last assistant message with actual content
      for (let i = conversationMessages.length - 1; i >= 0; i--) {
        if (
          conversationMessages[i].role === "assistant" &&
          conversationMessages[i].content &&
          conversationMessages[i].content.trim().length > 0
        ) {
          console.log("📝 Returning last valid assistant response");
          console.groupEnd();
          return {
            success: true,
            response: conversationMessages[i].content,
            conversationHistory: conversationMessages,
          };
        }
      }
    }

    console.groupEnd();

    const finalMessage = conversationMessages[conversationMessages.length - 1];
    return {
      success: true,
      response:
        finalMessage.role === "assistant" && finalMessage.content
          ? finalMessage.content
          : "Tools executed successfully. Check the results above for details.",
      conversationHistory: conversationMessages,
    };
  };

  // Helper function to get all file paths from workspace structure
  const getAllFilePaths = (node, currentPath = "") => {
    const paths = [];
    const fullPath = currentPath ? `${currentPath}/${node.name}` : node.name;

    if (node.type === "file") {
      paths.push(fullPath);
    }

    if (node.children) {
      for (const child of node.children) {
        paths.push(...getAllFilePaths(child, fullPath));
      }
    }

    return paths;
  };

  const onSendMessage = async (message, isRegeneration = false) => {
    console.group("🚀 onSendMessage Called");
    console.log("📝 Message:", message);
    console.log("🔄 Is Regeneration:", isRegeneration);
    console.log("👤 Auth Status:", auth.isAuthenticated);

    const { isAuthenticated } = auth;

    if (!isAuthenticated) {
      console.warn("⚠️ User not authenticated - showing login message");
      setMessages([
        ...messages,
        { message, isUserSubmitted: true, isComplete: true },
        {
          message: "You must be logged in to use the chatbot.",
          isUserSubmitted: false,
          isComplete: false,
        },
      ]);
      console.groupEnd();
      return;
    }

    console.log("✅ User authenticated - proceeding...");

    const newMessages = isRegeneration
      ? [
          ...messages.slice(0, messages.length - 1),
          {
            message: "",
            isUserSubmitted: false,
            isComplete: false,
            isLoading: true,
          },
        ]
      : [
          ...messages,
          { message, isUserSubmitted: true, isComplete: false },
          {
            message: "",
            isUserSubmitted: false,
            isComplete: false,
            isLoading: true,
          },
        ];

    console.log("📨 New messages array length:", newMessages.length);

    setMessages(newMessages);
    setIsGenerating(true);
    setResponseFinished(false);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      // Use workspaceRoot from context if available, otherwise fallback to window.workspaceStructure.name
      // If neither is available, use null to let the backend decide
      let workspaceRootPath =
        workspaceRoot || window.workspaceStructure?.name || null;

      // If the path is just a name like "social-bot" and we are NOT in Tauri (web mode),
      // we should probably treat it as a web workspace path
      if (
        workspaceRootPath &&
        !workspaceRootPath.includes("/") &&
        !workspaceRootPath.includes("\\")
      ) {
        // It's likely just a name, not a path.
        // If we are in web mode, we might want to prefix it or leave it null if the backend handles it.
        // But the issue is the backend tries to use it as a path.

        // If we are in a real environment (not web), we should probably use null if it's just a name
        // so the backend uses process.cwd()
        if (!window.location.pathname.includes("/workspace/")) {
          workspaceRootPath = null;
        }
      }

      // If workspaceRootPath is still "social-bot" (or any single name) and we are in a local dev environment,
      // it's likely incorrect. Let's force it to null to let the backend use process.cwd()
      if (
        workspaceRootPath &&
        !workspaceRootPath.includes("/") &&
        !workspaceRootPath.includes("\\")
      ) {
        workspaceRootPath = null;
      }

      console.log("Workspacerootpath", workspaceRootPath);

      if (isTauri()) {
        const savedPath = localStorage.getItem("tauriDirectoryPath");
        if (savedPath) {
          workspaceRootPath = savedPath;
          console.log(
            "🖥️ Using Tauri workspace path from localStorage:",
            savedPath
          );
        }
      }

      if (!workspaceRootPath) {
        workspaceRootPath = "/Users/uka.osim/iris";
      }

      if (isDevelopment) {
        console.group("📂 Workspace & Files Context");
        console.log("📁 Workspace Root:", workspaceRootPath);
        console.log("🖥️ Is Tauri:", isTauri());
        console.log("📋 User-selected files:", filesInContext.length, "files");
      }

      // ✅ Process user-selected files from context panel
      const filesWithContent = [];

      if (
        workspaceRoot &&
        (workspaceRoot.startsWith("/workspace/") || isTauri())
      ) {
        console.group("🔍 Reading user-selected files...");

        for (const file of filesInContext) {
          console.group(`📄 Processing: ${file.name}`);

          // If file already has content, use it
          if (file.content) {
            console.log("✅ Already has content");
            filesWithContent.push({
              name: file.name,
              path: file.path,
              content: file.content,
              size: file.content.length,
            });
            console.groupEnd();
            continue;
          }

          // Tauri mode: read file using Tauri API
          if (isTauri()) {
            try {
              const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
              const content = await readTextFile(file.path);
              if (isDevelopment) {
                console.log(
                  "✅ Tauri file read successfully:",
                  content.length,
                  "chars"
                );
              }

              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: content,
                size: content.length,
              });
            } catch (err) {
              console.error("❌ Failed to read Tauri file:", err);
              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: null,
                error: err.message,
              });
            }
            console.groupEnd();
            continue;
          }

          // Web mode: read from file handle
          console.log("Path:", file.path);
          console.log("Has handle:", !!file.handle);

          if (file.handle && typeof file.handle.getFile === "function") {
            try {
              const fileObj = await file.handle.getFile();
              console.log("📥 File object retrieved, size:", fileObj.size);

              const content = await fileObj.text();
              console.log(
                "✅ Content read successfully, length:",
                content.length,
                "chars"
              );

              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: content,
                size: content.length,
              });
            } catch (err) {
              console.error("❌ Failed to read file:", err);
              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: null,
                error: err.message,
              });
            }
          } else {
            console.warn("⚠️ No valid handle for file");
            filesWithContent.push(file);
          }
          console.groupEnd();
        }

        console.log(
          "✅ User-selected files with content:",
          filesWithContent.length
        );
        console.groupEnd();
      } else {
        console.log(
          "ℹ️ Not a web/Tauri workspace - using filesInContext as-is"
        );
        filesWithContent.push(...filesInContext);
      }

      // AI will discover workspace structure - using tools
      const workspaceStructureInfo = null;
      console.log(
        "📊 Workspace structure: Will be discovered by AI using tools"
      );
      console.groupEnd();

      console.log("🚀 Starting AI conversation with tool execution...");

      // ✅ Call the conversation handler
      const result = await handleAIConversationWithTools(
        message,
        selectedModel,
        filesWithContent,
        workspaceRootPath,
        workspaceStructureInfo,
        abortController.signal,
        setMessages,
        newMessages
      );

      if (result.success) {
        let responseText = result.response;

        // Don't show tool execution details - keep it clean and human-friendly
        // The AI response already incorporates the tool results naturally

        setMessages([
          ...newMessages.slice(0, newMessages.length - 1),
          {
            message: responseText,
            isUserSubmitted: false,
            isComplete: true,
            isLoading: false,
          },
        ]);
      } else {
        throw new Error(result.error);
      }
    } catch (error) {
      console.group("❌ Error Caught");
      console.error("Error type:", error.name);
      console.error("Error message:", error.message);

      if (axios.isCancel(error) || error.name === "CanceledError") {
        console.warn("🛑 Request was cancelled by user");
        setMessages([
          ...newMessages.slice(0, newMessages.length - 1),
          {
            message: "_Response cancelled by user._",
            isUserSubmitted: false,
            isComplete: true,
            isLoading: false,
          },
        ]);
      } else {
        console.error("💥 Unexpected error:", error);
        console.error("Response data:", error.response?.data);
        console.error("Status code:", error.response?.status);

        let errorMessage = `Error: ${
          error.response?.data?.error ||
          error.message ||
          "Failed to generate response"
        }`;

        if (error.response?.status === 413) {
          errorMessage +=
            "\n\n⚠️ **Payload too large.** Remove some files from context. The AI will use tools to read files as needed.";
        }

        setMessages([
          ...newMessages.slice(0, newMessages.length - 1),
          {
            message: errorMessage,
            isUserSubmitted: false,
            isComplete: true,
            isLoading: false,
          },
        ]);
      }
      console.groupEnd();
    } finally {
      console.log("🏁 Cleaning up...");
      setIsGenerating(false);
      abortControllerRef.current = null;
      console.log("✅ Cleanup complete");
      console.groupEnd();
    }
  };

  const onStopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const onRegenerateResponse = () => {
    const lastQuery = messages[messages.length - 2].message;
    onSendMessage(lastQuery, true);
  };

  const onClearChat = () => {
    setMessages([]);
    localStorage.removeItem("iris_conversation_history");
    console.log("🗑️ Conversation history cleared");
  };

  const onContinueAction = (action, data) => {
    console.log("Continue action:", action, data);
    // Send the action as a new message to the AI
    onSendMessage(action, false);
  };

  const renderChatMessages = useCallback(() => {
    return messages.map((messagePayload, index) => {
      const { isUserSubmitted, message, isComplete, isLoading, toolResults } =
        messagePayload;

      return (
        <ChatMessage
          key={index}
          isUserSubmitted={isUserSubmitted}
          onRegenerateResponse={onRegenerateResponse}
          isComplete={isComplete}
          isLastMessage={index === messages.length - 1}
          isLoading={isLoading}
          toolResults={toolResults}
          onContinueAction={onContinueAction}
        >
          {message}
        </ChatMessage>
      );
    });
  }, [messages]);

  const handleRemoveFile = useCallback((index) => {
    setFilesInContext((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleAddFile = useCallback((file) => {
    if (file) {
      setFilesInContext((prev) => [...prev, file]);
    } else {
      const newFile = {
        name: "example.js",
        path: "/path/to/example.js",
      };
      setFilesInContext((prev) => [...prev, newFile]);
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  return (
    <div className={`chatBot ${isExpanded ? "expanded" : "collapsed"}`}>
      <div className="chatbot-header">
        <AiAgent className="chatbot-ai-icon" width={28} height={28} />
        <div className="chatbot-header-text">
          <h3>Chat</h3>
          {messages.length > 0 && (
            <button
              className="clear-chat-button"
              onClick={onClearChat}
              title="Clear conversation history"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {messages.length === 0 ? (
        <WelcomeBackdrop />
      ) : (
        <div id="messages">
          {renderChatMessages()}
          <div style={{ float: "left", clear: "both" }} ref={messagesEnd}></div>
        </div>
      )}

      <div className="chatbot-sticky-footer">
        {isGenerating && (
          <div className="chatbot-stop-container">
            <Button onClick={onStopGeneration} className="chatbot-stop-button">
              Stop Generating
            </Button>
          </div>
        )}

        <div className="chatbot-model-selector-container">
          <ModelSelector
            selectedModel={selectedModel}
            onModelChange={setSelectedModel}
          />
        </div>

        <ContextPanel
          filesInContext={filesInContext}
          onRemoveFile={handleRemoveFile}
          onAddFile={handleAddFile}
        />

        <TextField
          onSubmit={onSendMessage}
          placeholder="Describe what to build next"
          submitLabel={<Send className="svg-color-stroke-primary" />}
          disabled={isGenerating}
        />
      </div>
    </div>
  );
};

export default withAuth(ChatBot);
