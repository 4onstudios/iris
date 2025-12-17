/**
 * Get Symbols Tool (LSP-based)
 * Uses Language Server Protocol to extract symbols from a file
 * More accurate than regex-based parsing
 */

import { lspManager } from "../../library/lspManager.js";
import fs from "fs/promises";

const getSymbolsLSPTool = {
  name: "getSymbolsLSP",
  description: `Get all symbols (functions, classes, variables, types) from a file using LSP.
Provides accurate symbol information including:
- Symbol name and kind (function, class, variable, etc.)
- Exact location (line, character)
- Hierarchical structure (nested symbols)
- More accurate than regex-based parsing

Use this for:
- Understanding file structure
- Finding all functions/classes
- Navigation and code exploration
- Refactoring preparation`,

  parameters: {
    type: "object",
    properties: {
      filePath: {
        type: "string",
        description: "Absolute path to the file to analyze",
      },
    },
    required: ["filePath"],
  },

  async execute({ filePath }) {
    try {
      // Verify file exists
      await fs.access(filePath);

      // Get document symbols from LSP
      const symbols = await lspManager.getDocumentSymbols(filePath);

      if (!symbols || symbols.length === 0) {
        return {
          success: false,
          message: `No symbols found in ${filePath}`,
          filePath,
        };
      }

      // Convert symbol kinds to readable names
      const symbolKindNames = {
        1: "File",
        2: "Module",
        3: "Namespace",
        4: "Package",
        5: "Class",
        6: "Method",
        7: "Property",
        8: "Field",
        9: "Constructor",
        10: "Enum",
        11: "Interface",
        12: "Function",
        13: "Variable",
        14: "Constant",
        15: "String",
        16: "Number",
        17: "Boolean",
        18: "Array",
        19: "Object",
        20: "Key",
        21: "Null",
        22: "EnumMember",
        23: "Struct",
        24: "Event",
        25: "Operator",
        26: "TypeParameter",
      };

      // Parse symbols recursively
      const parseSymbol = (symbol) => {
        const range = symbol.range || symbol.location?.range;
        const selectionRange = symbol.selectionRange || range;

        const parsed = {
          name: symbol.name,
          kind: symbolKindNames[symbol.kind] || `Unknown(${symbol.kind})`,
          line: selectionRange.start.line + 1, // Convert to 1-based
          character: selectionRange.start.character + 1,
          endLine: range.end.line + 1,
          endCharacter: range.end.character + 1,
          detail: symbol.detail || undefined,
        };

        // Parse children recursively
        if (symbol.children && symbol.children.length > 0) {
          parsed.children = symbol.children.map(parseSymbol);
        }

        return parsed;
      };

      const parsedSymbols = symbols.map(parseSymbol);

      // Flatten symbols for summary (without children)
      const flattenSymbols = (symbols, prefix = "") => {
        const result = [];
        for (const symbol of symbols) {
          const fullName = prefix ? `${prefix}.${symbol.name}` : symbol.name;
          result.push({
            name: fullName,
            kind: symbol.kind,
            line: symbol.line,
            detail: symbol.detail,
          });

          if (symbol.children) {
            result.push(...flattenSymbols(symbol.children, fullName));
          }
        }
        return result;
      };

      const flatSymbols = flattenSymbols(parsedSymbols);

      // Group by kind
      const symbolsByKind = {};
      flatSymbols.forEach((symbol) => {
        if (!symbolsByKind[symbol.kind]) {
          symbolsByKind[symbol.kind] = [];
        }
        symbolsByKind[symbol.kind].push(symbol);
      });

      return {
        success: true,
        filePath,
        totalSymbols: flatSymbols.length,
        hierarchical: parsedSymbols,
        flat: flatSymbols,
        byKind: symbolsByKind,
        summary: Object.keys(symbolsByKind).map((kind) => ({
          kind,
          count: symbolsByKind[kind].length,
        })),
      };
    } catch (error) {
      return {
        success: false,
        error: error.message,
        filePath,
      };
    }
  },
};

export default getSymbolsLSPTool;
