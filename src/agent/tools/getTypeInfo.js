/**
 * Get Type Information Tool
 * Uses LSP to retrieve type information for a symbol at a specific position
 */

import { lspManager } from "../../library/lspManager.js";
import fs from "fs/promises";

const getTypeInfoTool = {
  name: "getTypeInfo",
  description: `Get type information and documentation for a symbol at a specific position in a file.
Returns hover information including type definitions, function signatures, and documentation.
Requires line and character position (1-based indexing).

Use this when you need to:
- Understand what type a variable has
- See function signatures and parameters
- Read inline documentation
- Understand API contracts`,

  parameters: {
    type: "object",
    properties: {
      filePath: {
        type: "string",
        description: "Absolute path to the file",
      },
      line: {
        type: "number",
        description: "Line number (1-based) where the symbol is located",
      },
      character: {
        type: "number",
        description: "Character position (1-based) within the line",
      },
    },
    required: ["filePath", "line", "character"],
  },

  async execute({ filePath, line, character }) {
    try {
      // Verify file exists
      await fs.access(filePath);

      // Get hover information from LSP
      const hoverInfo = await lspManager.getHover(filePath, line, character);

      if (!hoverInfo || !hoverInfo.contents) {
        return {
          success: false,
          message: `No type information available at ${filePath}:${line}:${character}`,
          filePath,
          position: { line, character },
        };
      }

      // Extract content (can be string or MarkupContent)
      let content = "";
      if (typeof hoverInfo.contents === "string") {
        content = hoverInfo.contents;
      } else if (hoverInfo.contents.value) {
        content = hoverInfo.contents.value;
      } else if (Array.isArray(hoverInfo.contents)) {
        content = hoverInfo.contents
          .map((c) => (typeof c === "string" ? c : c.value || ""))
          .join("\n\n");
      }

      return {
        success: true,
        filePath,
        position: { line, character },
        range: hoverInfo.range,
        typeInfo: content,
        raw: hoverInfo,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message,
        filePath,
        position: { line, character },
      };
    }
  },
};

export default getTypeInfoTool;
