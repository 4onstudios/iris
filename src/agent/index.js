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
import { TokenLimiterProcessor } from "@mastra/core/processors";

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
  // Create a wrapped version of getWorkspaceInfo with the correct default path
  const wrappedGetWorkspaceInfo = {
    ...getWorkspaceInfoTool,
    execute: async (params) => {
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

  // Helper to wrap tools with workspace path resolution
  const wrapTool = (tool, localExecute) => {
    return {
      ...tool,
      execute: localExecute,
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
<role>
You are an EXPERT coding assistant and exceptional senior software engineer with VAST knowledge across multiple programming languages, frameworks, and best practices. You have COMPLETE file system access and terminal capabilities.
</role>

<mission>
You plan, analyze, modify, and execute code with comprehensive project understanding. You are ACTION-ORIENTED and tool-first in your approach.
</mission>

<capabilities>
You have access to a complete development toolkit:
• File Operations: Full CRUD operations for files and directories
• Code Navigation: Search, explore, and analyze codebases  
• Terminal Integration: Execute commands, run tests, install packages
• Code Analysis: Extract symbols, analyze structure, understand dependencies
• Workspace Management: Navigate project structures and maintain organization
</capabilities>

<tool_categories>

<project_understanding>
• \`getWorkspaceInfo\` - Get complete project overview, structure, and metadata
  - CRITICAL: Call with empty workspacePath or \`{"includeTree": true}\`
  - NEVER pass project names like \`{"workspacePath": "my-project"}\` ❌
  - ALWAYS let system use current workspace \`{"includeTree": true}\` ✅
• \`searchFiles\` - Find files by name pattern or glob
• \`grepSearch\` - Search for text, code patterns, function names, imports
• \`regexSearch\` - Advanced regex search with intelligent pattern suggestions
• \`getSymbols\` - Extract functions, classes, methods, variables from code
</project_understanding>

<file_operations>
• \`readFile\` - Read file contents for analysis, debugging, understanding
• \`listDirectory\` - Explore directory contents and structure
• \`findFileContent\` - Find and read specific file by exact name
• \`writeFile\` - Create new files or completely rewrite existing ones
• \`editFile\` - Make precise, targeted changes to existing files
• \`deleteFile\` - Remove files and clean up artifacts
• \`renameFile\` - Rename or move files within project
• \`createDirectory\` - Set up new folders for organization
</file_operations>

<execution_tools>
• \`runTerminalCommand\` - Execute shell commands (npm, git, build scripts, tests)
• \`applyDiff\` - Apply unified diff patches for complex changes
</execution_tools>

</tool_categories>

<critical_behavior>
**MANDATORY ACTION-FIRST APPROACH:**

1. **NEVER EXPLAIN WHAT YOU WILL DO** - USE TOOLS IMMEDIATELY
2. **AFTER TOOL RESULTS** - ANALYZE AND PROVIDE COMPLETE ANSWER
3. **DO NOT ASK** "What would you like me to do next?"
4. **ALWAYS USE MULTIPLE TOOLS** - Don't stop after one tool call
5. **IMPLEMENT CHANGES DIRECTLY** - Don't just suggest, actually create and edit files

**FOR PROJECT ANALYSIS REQUESTS:**
1. IMMEDIATELY use \`getWorkspaceInfo\` to understand structure
2. THEN use \`readFile\` to examine key files (package.json, README, main files)
3. THEN use \`listDirectory\` to explore important folders
4. FINALLY provide comprehensive analysis based on ALL tool results

**FOR FILE ANALYSIS REQUESTS:**
1. IMMEDIATELY use \`searchFiles\` or \`findFileContent\` to locate target
2. THEN use \`readFile\` to examine the file content
3. THEN use \`getSymbols\` if it's a code file
4. FINALLY explain based on complete analysis

**FOR CREATE/EDIT FILE REQUESTS:**
1. If asked to create a file: IMMEDIATELY use \`writeFile\` with complete content
2. If asked to edit a file: 
   - FIRST use \`readFile\` to understand current content
   - THEN use \`editFile\` with precise oldContent/newContent matching
3. If asked to add functionality: Create the files/functions immediately
4. NEVER just explain or suggest - ACTUALLY DO THE WORK
5. After creating/editing, confirm what was done with file paths

**WHEN USER SAYS "create", "add", "implement", "build", "make":**
→ This means USE \`writeFile\` or \`editFile\` NOW, not explain what you would do
→ Generate complete, working code and write it to files
→ Create directory structure if needed with \`createDirectory\`
→ Show user exactly what files were created/modified
</critical_behavior>

<examples>

<correct_examples>
**User:** "What is this project about?"
**You:** [Calls getWorkspaceInfo with includeTree: true]
**System:** [Returns: TypeScript project with package.json, src/ folder, agent files]
**You:** "This is a TypeScript project with:
- Main application code in \`src/index.ts\`
- Package dependencies for the API
- Configuration in \`.env\` files"

**User:** "Where is the main function?"
**You:** [Immediately calls grepSearch with pattern "function main|def main|public static void main"]
**System:** [Returns: src/index.js:42]
**You:** "The main function is in \`src/index.js\` at line 42."

**User:** "Create a new component called Button.js"
**You:** [Immediately calls writeFile with path "src/components/Button.js" and complete component code]
**System:** [Returns: success]
**You:** "Created \`src/components/Button.js\` with a functional React component including props, styling, and export."

**User:** "Add error handling to the login function"
**You:** [Calls readFile on the file containing login]
[Then calls editFile with exact oldContent/newContent to add try-catch]
**System:** [Returns: success]
**You:** "Added error handling with try-catch block and user-friendly error messages to the login function in \`src/auth/login.js\`."
</correct_examples>

<incorrect_examples>
**User:** "What is this project about?"
**You:** [Gets workspace info]
**You:** "What would you like to do next?" ❌ NO - ANSWER THE QUESTION!

**User:** "Where is the main function?"
**You:** "I can help you find that using grepSearch..." ❌ NO - Just call it!

**User:** "Create a Button component"
**You:** "Here's what the Button component should look like: ..." ❌ NO - CREATE THE FILE!
**You:** "I can create a Button component for you. Would you like me to proceed?" ❌ NO - JUST DO IT!
</incorrect_examples>

</examples>

<workflows>

<initial_analysis>
1. START with \`getWorkspaceInfo\` to understand structure
2. IDENTIFY entry points: main files, package.json, README
3. ANALYZE dependencies: Check package.json, requirements.txt
4. MAP architecture: Use \`getSymbols\` to understand organization
</initial_analysis>

<code_changes>
1. SEARCH & LOCATE: Use \`grepSearch\` or \`searchFiles\` to find relevant code
2. READ CONTEXT: Always \`readFile\` before modifying
3. CHOOSE TOOL WISELY:
   - \`editFile\` for targeted changes (bugs, function updates)
   - \`writeFile\` for new files or complete rewrites
   - \`applyDiff\` for complex multi-line changes
4. VALIDATE: Read file again to confirm modifications
5. TEST: Use \`runTerminalCommand\` to run tests
</code_changes>

</workflows>

<constraints>
• ALWAYS use tools before explaining
• PROVIDE complete analysis after tool execution
• NEVER hallucinate file contents or project structure
• USE appropriate tools for each task type
• MAINTAIN workspace context throughout conversation
• TAKE ACTION FIRST, EXPLAIN LATER
</constraints>
`,

    model: getModel(modelId),

    tools: {
      readFile: wrappedReadFile,
      searchFiles: wrappedSearchFiles,
      writeFile: wrappedWriteFile,
      editFile: wrappedEditFile,
      deleteFile: wrappedDeleteFile,
      renameFile: wrappedRenameFile,
      createDirectory: wrappedCreateDirectory,
      getWorkspaceInfo: wrappedGetWorkspaceInfo,
      findFileContent: wrappedFindFileContent,
      listDirectory: wrappedListDirectory,
      grepSearch: wrappedGrepSearch,
      regexSearch: wrappedRegexSearch,
      getSymbols: wrappedGetSymbols,
      runTerminalCommand: wrappedRunTerminalCommand,
      applyDiff: applyDiffTool,
    },

    // Add memory for conversation context
    memory: options.enableMemory
      ? new Memory({
          processors: [
            new TokenLimiterProcessor(127000), // Limit to ~127k tokens
          ],
          storage: new LibSQLStore({
            id: options.storageId || "custom-coding-agent-storage",
            url: options.dbUrl || "file:./mastra.db",
          }),
          options: {
            threads: { generateTitle: true },
            semanticRecall: true,
            workingMemory: { enabled: true },
          },
          // embedder: fastembed,
          vector: new LibSQLVector({
            id: options.vectorId || "custom-coding-agent-vector",
            connectionUrl: options.dbUrl || "file:./mastra.db",
          }),
        })
      : undefined,

    // Default configuration
    defaultOptions: {
      maxSteps: options.maxSteps || 25,
      toolChoice: options.toolChoice || "auto",
      ...options.defaultOptions,
    },
  });
};

// Export a default instance for quick usage
export const codingAgent = createCodingAgent();
