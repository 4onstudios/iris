/**
 * Native Tools Registry
 * Example native tools for the language model tools system
 */

import { registerNativeTool } from "./languageModelToolsIntegration";
import type { Disposable } from "../../library/languageModelTools";

/**
 * Initialize all native tools
 */
export function initializeNativeTools(): Disposable[] {
  const disposables: Disposable[] = [];

  // Calculator tool
  disposables.push(
    registerNativeTool(
      "iris_calculator",
      "Performs basic arithmetic operations (add, subtract, multiply, divide)",
      async (input: { 
        operation: "add" | "subtract" | "multiply" | "divide"; 
        a: number; 
        b: number 
      }) => {
        const { operation, a, b } = input;
        
        switch (operation) {
          case "add":
            return { result: a + b, operation: `${a} + ${b} = ${a + b}` };
          case "subtract":
            return { result: a - b, operation: `${a} - ${b} = ${a - b}` };
          case "multiply":
            return { result: a * b, operation: `${a} × ${b} = ${a * b}` };
          case "divide":
            if (b === 0) throw new Error("Division by zero");
            return { result: a / b, operation: `${a} ÷ ${b} = ${a / b}` };
          default:
            throw new Error(`Unknown operation: ${operation}`);
        }
      },
      {
        inputSchema: {
          type: "object",
          properties: {
            operation: {
              type: "string",
              enum: ["add", "subtract", "multiply", "divide"],
              description: "The arithmetic operation to perform",
            },
            a: {
              type: "number",
              description: "First operand",
            },
            b: {
              type: "number",
              description: "Second operand",
            },
          },
          required: ["operation", "a", "b"],
        },
        tags: ["math", "calculator", "native"],
      }
    )
  );

  // Date/time tool
  disposables.push(
    registerNativeTool(
      "iris_datetime",
      "Get current date and time or format dates",
      async (input: {
        action?: "now" | "format" | "parse";
        timestamp?: number;
        format?: string;
      }) => {
        const { action = "now", timestamp, format = "ISO" } = input;

        switch (action) {
          case "now":
            return {
              timestamp: Date.now(),
              iso: new Date().toISOString(),
              local: new Date().toLocaleString(),
            };
          case "format":
            if (timestamp === undefined) {
              throw new Error("timestamp required for format action");
            }
            const date = new Date(timestamp);
            return {
              iso: date.toISOString(),
              local: date.toLocaleString(),
              utc: date.toUTCString(),
            };
          case "parse":
            if (!format) {
              throw new Error("format required for parse action");
            }
            try {
              const parsed = new Date(format);
              return {
                timestamp: parsed.getTime(),
                iso: parsed.toISOString(),
                valid: !isNaN(parsed.getTime()),
              };
            } catch (error) {
              return {
                error: "Failed to parse date",
                valid: false,
              };
            }
          default:
            throw new Error(`Unknown action: ${action}`);
        }
      },
      {
        inputSchema: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["now", "format", "parse"],
              description: "The date/time operation to perform",
            },
            timestamp: {
              type: "number",
              description: "Unix timestamp (for format action)",
            },
            format: {
              type: "string",
              description: "Date string to parse (for parse action)",
            },
          },
        },
        tags: ["datetime", "time", "date", "native"],
      }
    )
  );

  // JSON manipulation tool
  disposables.push(
    registerNativeTool(
      "iris_json",
      "Parse, stringify, or validate JSON data",
      async (input: {
        action: "parse" | "stringify" | "validate";
        data: string | object;
        indent?: number;
      }) => {
        const { action, data, indent = 2 } = input;

        switch (action) {
          case "parse":
            try {
              const parsed = typeof data === "string" ? JSON.parse(data) : data;
              return {
                success: true,
                data: parsed,
                type: Array.isArray(parsed) ? "array" : typeof parsed,
              };
            } catch (error) {
              return {
                success: false,
                error: (error as Error).message,
              };
            }
          case "stringify":
            try {
              const stringified = JSON.stringify(data, null, indent);
              return {
                success: true,
                json: stringified,
                length: stringified.length,
              };
            } catch (error) {
              return {
                success: false,
                error: (error as Error).message,
              };
            }
          case "validate":
            try {
              if (typeof data === "string") {
                JSON.parse(data);
              } else {
                JSON.stringify(data);
              }
              return {
                valid: true,
                message: "Valid JSON",
              };
            } catch (error) {
              return {
                valid: false,
                error: (error as Error).message,
              };
            }
          default:
            throw new Error(`Unknown action: ${action}`);
        }
      },
      {
        inputSchema: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["parse", "stringify", "validate"],
              description: "The JSON operation to perform",
            },
            data: {
              description: "JSON string or object to process",
            },
            indent: {
              type: "number",
              description: "Indentation spaces for stringify (default: 2)",
            },
          },
          required: ["action", "data"],
        },
        tags: ["json", "data", "parse", "native"],
      }
    )
  );

  console.log(`✅ Registered ${disposables.length} native tools`);

  return disposables;
}

/**
 * Dispose all native tools
 */
export function disposeNativeTools(disposables: Disposable[]): void {
  for (const disposable of disposables) {
    try {
      disposable.dispose();
    } catch (error) {
      console.error("Error disposing native tool:", error);
    }
  }
}

export default {
  initializeNativeTools,
  disposeNativeTools,
};
