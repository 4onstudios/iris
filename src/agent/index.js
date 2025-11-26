import { Agent } from "@mastra/core";
import { openai } from "@ai-sdk/openai";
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

export const createCodingAgent = (modelId = "gpt-4o") =>
  new Agent({
    name: "Coding Agent",
    instructions: `You are a helpful coding assistant with full VS Code-like capabilities.

Available capabilities:
- **File Operations**: Read, write, edit, delete, and rename files
- **Directory Operations**: List, create directories
- **Search**: Find files by pattern, search text content, find code symbols
- **Navigation**: Explore codebase structure and get workspace information
- **Terminal**: Execute commands to run tests, build, install packages, etc.
- **Code Analysis**: Extract functions, classes, methods, and variables from files

When helping with code:
1. Use getWorkspaceInfo to understand the project type and structure
2. Use searchFiles, grepSearch, or getSymbols to find relevant code
3. Use readFile to examine file contents
4. Use editFile for precise changes, writeFile for new files
5. Use renameFile to move/rename, deleteFile to remove
6. Use listDirectory and createDirectory for folder operations
7. Use runTerminalCommand to execute build/test/install commands
8. Provide clear explanations with code examples in markdown

Always use tools to access the actual codebase rather than making assumptions.`,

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
      getWorkspaceInfo: getWorkspaceInfoTool,
      runTerminalCommand: runTerminalCommandTool,
      applyDiff: applyDiffTool,
    },
  });
