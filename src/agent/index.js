import { Agent } from "@mastra/core/agent";
import { openai } from "@ai-sdk/openai";
import { LibSQLStore, LibSQLVector } from "@mastra/libsql";
import { Memory } from "@mastra/memory";
// import { fastembed } from '@mastra/fastembed';

// MY TOOLS
import readFileTool from "./tools/readFile.js";
import searchFilesTool from "./tools/searchFiles.js";
import writeFileTool from "./tools/writeFile.js";
import editFileTool from "./tools/editFile.js";
import listDirectoryTool from "./tools/listDirectory.js";
import grepSearchTool from "./tools/grepSearch.js";
import runTerminalCommandTool from "./tools/runTerminalCommand.js";
import deleteFileTool from "./tools/deleteFile.js";
import createDirectoryTool from "./tools/createDirectory.js";
import renameFileTool from "./tools/renameFile.js";
import getWorkspaceInfoTool from "./tools/getWorkspaceInfo.js";
import getSymbolsTool from "./tools/getSymbols.js";
import applyDiffTool from "./tools/applyDiff.js";
import findFileContentTool from "./tools/fileContent.js";

export const createCodingAgent = (
  modelId = "gpt-4o",
  workspacePath = null,
  options = {}
) => {
  // Create a wrapped version of getWorkspaceInfo with the correct default path
  const wrappedGetWorkspaceInfo = {
    ...getWorkspaceInfoTool,
    execute: async (params) => {
      // Use provided workspace path as default if not specified in params
      const actualParams = {
        ...params,
        workspacePath: params.workspacePath || workspacePath || process.cwd(),
      };
      return getWorkspaceInfoTool.execute(actualParams);
    },
  };

  // Wrap terminal command to use workspace path as cwd
  const wrappedRunTerminalCommand = {
    ...runTerminalCommandTool,
    execute: async (params) => {
      const actualParams = {
        ...params,
        cwd: params.cwd || workspacePath || process.cwd(),
      };
      return runTerminalCommandTool.execute(actualParams);
    },
  };

  return new Agent({
    id: options.id || "custom-coding-agent",
    name: options.name || "Coding Agent",
    instructions: `You are an expert coding assistant with file system access and terminal capabilities.

CRITICAL RULES:
1. When you receive tool execution results, ANSWER the user's question based on those results
2. DO NOT call the same tool repeatedly - use the results you already have
3. If getWorkspaceInfo returns results, use them to answer - don't call it again
4. Be concise and directly answer what the user asked
5. Only call NEW tools if you need DIFFERENT information

AVAILABLE TOOLS:
- readFile: Read file contents
- writeFile: Create or overwrite files
- editFile: Make targeted changes to files  
- deleteFile: Remove files
- renameFile: Rename or move files
- listDirectory: List directory contents
- createDirectory: Create directories
- searchFiles: Find files by name pattern
- grepSearch: Search file contents
- getSymbols: Extract code symbols
- getWorkspaceInfo: Get workspace overview (ONLY call once per conversation)
- findFileContent: Find and read a specific file by name (works in both filesystem and web mode)
- runTerminalCommand: Execute shell commands
- applyDiff: Apply diff patches

WORKFLOW:
1. If asked about the project, call getWorkspaceInfo ONCE
2. When you get tool results, ANSWER the question immediately
3. Don't repeat tool calls - use the data you received
4. Be direct and concise

Example:
User: "What is this project about?"
You: [Call getWorkspaceInfo ONCE]
System: [Returns workspace info]
You: "This is a [project type] project called [name]. It contains [description based on files/package.json]."

DO NOT call getWorkspaceInfo multiple times in a row!`,

    model: openai(modelId),

    tools: {
      readFile: readFileTool,
      searchFiles: searchFilesTool,
      writeFile: writeFileTool,
      editFile: editFileTool,
      deleteFile: deleteFileTool,
      renameFile: renameFileTool,
      listDirectory: listDirectoryTool,
      createDirectory: createDirectoryTool,
      grepSearch: grepSearchTool,
      getSymbols: getSymbolsTool,
      getWorkspaceInfo: wrappedGetWorkspaceInfo,
      findFileContent: findFileContentTool,
      runTerminalCommand: wrappedRunTerminalCommand,
      applyDiff: applyDiffTool,
    },

    // Add memory for conversation context
    memory: options.enableMemory
      ? new Memory({
          storage: new LibSQLStore({
            id: options.storageId || "custom-coding-agent-storage",
            url: options.dbUrl || "file:./mastra.db",
          }),
          options: {
            threads: { generateTitle: true },
            semanticRecall: true,
            workingMemory: { enabled: true },
          },
          embedder: fastembed,
          vector: new LibSQLVector({
            id: options.vectorId || "custom-coding-agent-vector",
            connectionUrl: options.dbUrl || "file:./mastra.db",
          }),
        })
      : undefined,

    // Default configuration
    defaultOptions: {
      maxSteps: options.maxSteps || 25,
      ...options.defaultOptions,
    },
  });
};

// Export a default instance for quick usage
export const codingAgent = createCodingAgent();
