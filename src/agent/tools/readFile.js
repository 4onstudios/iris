import fs from "fs/promises";
import path from "path";
import { z } from "zod";
import { knowledgeGraph } from "../../library/knowledgeGraph.js";

/**
 * Detect language from file extension
 */
function detectLanguage(filePath) {
  const ext = filePath.split(".").pop()?.toLowerCase();
  const langMap = {
    js: "javascript",
    jsx: "jsx",
    ts: "typescript",
    tsx: "tsx",
    py: "python",
    java: "java",
    go: "go",
    cpp: "cpp",
    c: "c",
    cs: "csharp",
    rb: "ruby",
    php: "php",
  };
  return langMap[ext] || "text";
}

/**
 * Tool for reading file contents
 * @param {Object} params - The parameters for reading a file
 * @param {string} params.filePath - The path to the file to read
 * @param {string} [params.encoding='utf8'] - The encoding to use when reading the file
 * @param {boolean} [params.parseWithKnowledgeGraph=true] - Whether to parse file with knowledge graph
 * @returns {Promise<Object>} Object containing success status and file content or error
 */
export async function readFile({
  filePath,
  encoding = "utf8",
  parseWithKnowledgeGraph = true,
}) {
  try {
    // Validate input
    if (!filePath) {
      return {
        success: false,
        error: "File path is required",
      };
    }

    // Get workspace root from environment or use current directory
    const workspaceRoot = process.cwd();

    // If path is already absolute, use it; otherwise resolve from workspace root
    const absolutePath = path.isAbsolute(filePath)
      ? filePath
      : path.join(workspaceRoot, filePath);

    // Check if file exists
    try {
      await fs.access(absolutePath, fs.constants.R_OK);
    } catch (err) {
      return {
        success: false,
        error: `File not found or not readable: ${filePath}`,
        attemptedPath: absolutePath,
      };
    }

    // Get file stats
    const stats = await fs.stat(absolutePath);

    if (!stats.isFile()) {
      return {
        success: false,
        error: `Path is not a file: ${filePath}`,
      };
    }

    // Read file content
    const content = await fs.readFile(absolutePath, encoding);

    // Parse with knowledge graph if enabled and file is code
    let parseResult = null;
    const language = detectLanguage(absolutePath);
    const codeLanguages = [
      "javascript",
      "jsx",
      "typescript",
      "tsx",
      "python",
      "java",
      "go",
    ];

    if (parseWithKnowledgeGraph && codeLanguages.includes(language)) {
      try {
        knowledgeGraph.indexFile({
          path: absolutePath,
          name: path.basename(absolutePath),
          content,
          language,
        });

        // Get code summary from knowledge graph
        const node = knowledgeGraph.nodes.get(absolutePath);
        if (node) {
          const components = [];
          knowledgeGraph.nodes.forEach((n) => {
            if (n.metadata.filePath === absolutePath && n.id !== absolutePath) {
              components.push({
                type: n.type,
                name: n.metadata.name || n.id.split(":").pop(),
                line: n.metadata.startLine,
              });
            }
          });

          parseResult = {
            parsed: true,
            language,
            components,
            tokenCount: node.tokenCount,
            relationships: Array.from(node.relationships).map((rel) => ({
              type: rel.type,
              target: rel.nodeId,
            })),
          };
        }
      } catch (parseError) {
        console.error("Knowledge graph parsing error:", parseError);
        parseResult = {
          parsed: false,
          error: parseError.message,
        };
      }
    }

    return {
      success: true,
      filePath: absolutePath,
      content,
      size: stats.size,
      lastModified: stats.mtime,
      knowledgeGraph: parseResult,
    };
  } catch (error) {
    return {
      success: false,
      error: error.message,
    };
  }
}

/**
 * Tool metadata for agent system
 */
export const readFileTool = {
  description:
    "Read the contents of a file from the file system and optionally parse it with the knowledge graph for code analysis",
  parameters: z.object({
    filePath: z
      .string()
      .describe("The path to the file to read (can be relative or absolute)"),
    encoding: z
      .enum(["utf8", "ascii", "base64", "binary", "hex"])
      .default("utf8")
      .describe("The encoding to use when reading the file"),
    parseWithKnowledgeGraph: z
      .boolean()
      .default(true)
      .describe(
        "Whether to automatically parse code files with the knowledge graph for enhanced analysis"
      ),
  }),
  execute: readFile,
};

export default readFileTool;
