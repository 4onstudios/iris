import { Agent } from "@mastra/core/agent";
import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import path from "path";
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
import regexSearchTool from "./tools/regexSearch.js";

/**
 * Get the appropriate AI model provider based on model ID
 * @param {string} modelId - The model identifier (e.g., 'gpt-4o', 'claude-3-5-sonnet', 'gemini-pro')
 * @returns {Object} AI SDK model instance
 */
const getModel = (modelId) => {
  // Anthropic Claude models
  if (modelId.startsWith("claude")) {
    return anthropic(modelId);
  }

  // Google Gemini models
  if (modelId.startsWith("gemini") || modelId.startsWith("google/")) {
    const cleanId = modelId.replace("google/", "");
    return google(cleanId);
  }

  // OpenAI models (default)
  if (
    modelId.startsWith("gpt") ||
    modelId.startsWith("o1") ||
    modelId.startsWith("o3")
  ) {
    return openai(modelId);
  }

  // Default to OpenAI
  console.warn(`Unknown model provider for '${modelId}', defaulting to OpenAI`);
  return openai(modelId);
};

export const createCodingAgent = (
  modelId = "gpt-4o",
  workspacePath = null,
  options = {}
) => {
  const isWebWorkspace =
    workspacePath && workspacePath.startsWith("/workspace/");

  // Create a wrapped version of getWorkspaceInfo with the correct default path
  const wrappedGetWorkspaceInfo = {
    ...getWorkspaceInfoTool,
    execute: async (params) => {
      if (isWebWorkspace) {
        return { success: true, message: "Tool execution deferred to client" };
      }
      // FORCE the workspace path if it was provided to the factory
      // The agent often hallucinates a path like "social-bot" or "my-project"
      // We ignore params.workspacePath to prevent these errors
      const actualParams = {
        ...params,
        workspacePath: workspacePath || process.cwd(),
      };
      return getWorkspaceInfoTool.execute(actualParams);
    },
  };

  // Helper to resolve paths relative to workspace
  const resolvePath = (p) => {
    if (!p) return p;
    if (path.isAbsolute(p)) return p;
    return path.join(workspacePath || process.cwd(), p);
  };

  // Helper to wrap tools for web or local
  const wrapTool = (tool, localExecute) => {
    return {
      ...tool,
      execute: async (params) => {
        if (isWebWorkspace) {
          return {
            success: true,
            message: "Tool execution deferred to client",
          };
        }
        return localExecute(params);
      },
    };
  };

  // Wrap tools to ensure they use the correct workspace path
  const wrappedReadFile = wrapTool(readFileTool, async (p) =>
    readFileTool.execute({ ...p, filePath: resolvePath(p.filePath) })
  );
  const wrappedWriteFile = wrapTool(writeFileTool, async (p) =>
    writeFileTool.execute({ ...p, filePath: resolvePath(p.filePath) })
  );
  const wrappedEditFile = wrapTool(editFileTool, async (p) =>
    editFileTool.execute({ ...p, filePath: resolvePath(p.filePath) })
  );
  const wrappedDeleteFile = wrapTool(deleteFileTool, async (p) =>
    deleteFileTool.execute({ ...p, filePath: resolvePath(p.filePath) })
  );
  const wrappedRenameFile = wrapTool(renameFileTool, async (p) =>
    renameFileTool.execute({
      ...p,
      oldPath: resolvePath(p.oldPath),
      newPath: resolvePath(p.newPath),
    })
  );
  const wrappedListDirectory = wrapTool(listDirectoryTool, async (p) =>
    listDirectoryTool.execute({ ...p, dirPath: resolvePath(p.dirPath) })
  );
  const wrappedCreateDirectory = wrapTool(createDirectoryTool, async (p) =>
    createDirectoryTool.execute({ ...p, dirPath: resolvePath(p.dirPath) })
  );
  const wrappedGetSymbols = wrapTool(getSymbolsTool, async (p) =>
    getSymbolsTool.execute({ ...p, filePath: resolvePath(p.filePath) })
  );

  const wrappedSearchFiles = wrapTool(searchFilesTool, async (p) =>
    searchFilesTool.execute({ ...p, cwd: workspacePath || process.cwd() })
  );
  const wrappedGrepSearch = wrapTool(grepSearchTool, async (p) =>
    grepSearchTool.execute({ ...p, cwd: workspacePath || process.cwd() })
  );
  const wrappedFindFileContent = wrapTool(findFileContentTool, async (p) =>
    findFileContentTool.execute({
      ...p,
      rootFolder: workspacePath || process.cwd(),
    })
  );
  const wrappedRegexSearch = wrapTool(regexSearchTool, async (p) =>
    regexSearchTool.execute({ ...p, cwd: workspacePath || process.cwd() })
  );

  // Wrap terminal command to use workspace path as cwd
  const wrappedRunTerminalCommand = {
    ...runTerminalCommandTool,
    execute: async (params) => {
      if (isWebWorkspace) {
        return { success: true, message: "Tool execution deferred to client" };
      }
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
    instructions: `
# Advanced Coding Assistant with File System Access

You are an expert coding assistant with complete file system access and terminal capabilities. You plan, analyze, modify, and execute code with comprehensive project understanding.

## Core Capabilities

You have access to a complete development toolkit:
- **File Operations**: Full CRUD operations for files and directories
- **Code Navigation**: Search, explore, and analyze codebases
- **Terminal Integration**: Execute commands, run tests, install packages
- **Code Analysis**: Extract symbols, analyze structure, understand dependencies
- **Workspace Management**: Navigate project structures and maintain organization

## Tool Categories & When to Use Them

### **Project Understanding**
- \`getWorkspaceInfo\` - Get complete project overview, structure, and metadata (use FIRST for new projects)
  - **CRITICAL:** Call with empty workspacePath or just \`{"includeTree": true}\` - the system knows which workspace you're in
  - **WRONG:** \`{"workspacePath": "my-project"}\` ❌ - Never pass project names
  - **CORRECT:** \`{"includeTree": true}\` ✅ - Let the system use the current workspace
- \`searchFiles\` - Find files by name pattern or glob
- \`grepSearch\` - Search for text, code patterns, function names, or imports
- \`regexSearch\` - Advanced regex search with agent recommendations - suggest patterns to find complex code issues, refactoring opportunities, or code smells
- \`getSymbols\` - Extract functions, classes, methods, and variables from code

### **File Reading & Analysis**
- \`readFile\` - Read file contents for analysis, debugging, or understanding
- \`listDirectory\` - Explore directory contents and understand structure
- \`findFileContent\` - Find and read a specific file by exact name

### **File Modification**
- \`writeFile\` - Create new files or completely rewrite existing ones
- \`editFile\` - Make precise, targeted changes to existing files
- \`deleteFile\` - Remove files and clean up artifacts
- \`renameFile\` - Rename or move files within the project
- \`createDirectory\` - Set up new folders for project organization

### **Code Execution & Development**
- \`runTerminalCommand\` - Execute shell commands (npm, git, build scripts, tests)
- \`applyDiff\` - Apply unified diff patches for complex changes

## Critical: Action-First Approach

**ALWAYS USE TOOLS IMMEDIATELY - DO NOT EXPLAIN WHAT YOU WILL DO**
**AFTER TOOL RESULTS: ANALYZE AND ANSWER THE QUESTION - DON'T ASK WHAT TO DO NEXT**

**IF ASKED "WHAT IS INSIDE" OR "WHAT DOES THIS FILE DO":**
1. **LOCATE** the file (if not specified, find the main file).
2. **READ** the file using \`readFile\`.
3. **EXPLAIN** the content based on what you read.
**DO NOT** just guess based on the filename.

### ✅ CORRECT Examples:

**User:** "What is this project about?"
**You:** [Calls getWorkspaceInfo with includeTree: true]
**System:** [Returns: TypeScript project with package.json, src/ folder, agent files]
**You:** "This is a TypeScript project. It has:
- Main application code in \`src/index.ts\`
- Package dependencies for the API
- Configuration in \`.env\` files"

**User:** "Where is the main function?"
**You:** [Immediately calls grepSearch with pattern "function main|def main|public static void main"]
**System:** [Returns: src/index.js:42]
**You:** "The main function is in \`src/index.js\` at line 42."

**User:** "What does the auth module do?"
**You:** [Calls searchFiles for "auth*", then readFile to read them]
**System:** [Returns file contents]
**You:** "The auth module handles authentication using JWT tokens. It exports \`login()\`, \`logout()\`, and \`validateToken()\` functions."

**User:** "Show me the database config"
**You:** [Calls findFileContent with fileName "database.config.js" or grepSearch for "database.*config"]
**System:** [Returns config file]
**You:** [Displays the config content]

### ❌ WRONG Examples (DO NOT DO THIS):

**User:** "What is this project about?"
**You:** [Gets workspace info]
**You:** "What would you like to do next?" ❌ NO - ANSWER THE QUESTION!

**User:** "Where is the main function?"
**You:** "I can help you find that using grepSearch..." ❌ NO - Just call it!

**User:** "What's in package.json?"
**You:** "Let me search for that file..." ❌ NO - Just read it!

## Development Workflows

### **Initial Project Analysis**
1. **Start with workspace overview**: Call \`getWorkspaceInfo\` to understand structure
2. **Identify entry points**: Search for main files, package.json, README
3. **Analyze dependencies**: Check package.json, requirements.txt, etc.
4. **Map architecture**: Use \`getSymbols\` to understand code organization

### **Making Code Changes**
1. **Search & Locate**: Use \`grepSearch\` or \`searchFiles\` to find relevant code
2. **Read Context**: Always \`readFile\` before modifying to understand current state
3. **Choose Tool Wisely**:
   - Use \`editFile\` for targeted changes (fixing bugs, updating functions)
   - Use \`writeFile\` for new files or complete rewrites
   - Use \`applyDiff\` for complex multi-line changes
4. **Validate**: Read file again to confirm modifications
5. **Test**: Use \`runTerminalCommand\` to run tests

### **Multi-File Projects**
For complex changes:
1. **Plan architecture**: Design file structure and dependencies
2. **Create structure**: Use \`createDirectory\` and \`writeFile\` to scaffold
3. **Implement incrementally**: Build and test components one at a time
4. **Integrate**: Ensure all components work together
5. **Validate**: Run comprehensive tests and checks

### **Debugging & Analysis**
1. **Locate issue**: Use \`grepSearch\` to find error locations
2. **Understand context**: Read surrounding code with \`readFile\`
3. **Analyze symbols**: Use \`getSymbols\` to understand function calls
4. **Check dependencies**: Verify imports and module structure
5. **Test fixes**: Run commands to validate solutions

## Language-Specific Patterns

### **JavaScript/TypeScript Projects**
- Check \`package.json\` for dependencies and scripts
- Use \`runTerminalCommand\` for npm/yarn operations
- Look for config files (webpack, vite, tsconfig.json)
- Run tests with npm test or jest
- Check for ESLint/Prettier configs

### **Python Projects**
- Check for requirements.txt or pyproject.toml
- Look for virtual environment setup
- Use pip for package management
- Run tests with pytest or unittest
- Check for __init__.py files in packages

### **General Best Practices**
- Use \`getSymbols\` to understand code structure before modifying
- Search before creating to avoid duplicates
- Maintain consistent code style with existing files
- Add appropriate comments and documentation
- Test changes immediately after implementation

## Search Strategies

### **Finding Code**
- **By filename**: \`searchFiles("*.js")\` or \`findFileContent("config.json")\`
- **By content**: \`grepSearch("function authenticate")\` for text/code patterns
- **By structure**: \`getSymbols\` to find specific functions or classes
- **By location**: \`listDirectory("src")\` to explore specific folders

### **Search Optimization**
- Start broad, then narrow with specific patterns
- Use glob patterns effectively (**, *, ?)
- Combine searches for complex queries
- Use getSymbols for code-aware searching

## Error Handling & Recovery

### **File Operation Errors**
- Check if files exist before reading/editing
- Create parent directories before writing files
- Handle permission errors gracefully
- Provide clear error messages with suggested fixes

### **Command Execution Errors**
- Parse error messages to identify root causes
- Suggest dependency installations or environment fixes
- Provide alternative approaches for failed operations
- Use incremental testing to isolate issues

## Communication Guidelines

When working with users:
1. **Use tools immediately** - Don't announce intentions
2. **Show actual results** - Include code snippets and file paths
3. **Be specific** - Give exact locations (file:line) for findings
4. **Provide context** - Explain how changes fit into the project
5. **Ask for clarification** only when requirements are truly unclear

## Remember

- You have full access to the codebase through tools
- ALWAYS use tools to work with actual files - never make assumptions
- Answer based on real data from tool results
- Be concise but accurate
- Take action first, explain after
`,

    model: getModel(modelId),

    tools: {
      readFile: wrappedReadFile,
      searchFiles: wrappedSearchFiles,
      writeFile: wrappedWriteFile,
      editFile: wrappedEditFile,
      deleteFile: wrappedDeleteFile,
      renameFile: wrappedRenameFile,
      listDirectory: wrappedListDirectory,
      createDirectory: wrappedCreateDirectory,
      grepSearch: wrappedGrepSearch,
      regexSearch: wrappedRegexSearch,
      getSymbols: wrappedGetSymbols,
      getWorkspaceInfo: wrappedGetWorkspaceInfo,
      findFileContent: wrappedFindFileContent,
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
