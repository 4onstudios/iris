/**
 * Language Model Tools Integration
 * Initializes and manages the language model tools system for Iris
 */

import { languageModelTools } from "../../library/languageModelTools";
import { createDefaultProvider } from "../../library/mcpServerProvider";
import type { McpServerConfig } from "../../library/mcpSettings";

/**
 * Initialize language model tools system
 */
export async function initializeLanguageModelTools(
  mcpServers: McpServerConfig[],
  workspacePath: string | null
): Promise<void> {
  console.log("🔧 Initializing Language Model Tools system...");

  // Set workspace path
  languageModelTools.setWorkspacePath(workspacePath);

  // Register MCP server provider
  const mcpProvider = createDefaultProvider(mcpServers);
  const mcpProviderDisposable = languageModelTools.registerMcpServerDefinitionProvider(
    "iris.default",
    mcpProvider
  );

  // Log available tools
  try {
    const tools = await languageModelTools.getAvailableTools();
    console.log(`✅ Language Model Tools initialized with ${tools.length} tools`);
    
    for (const tool of tools) {
      console.log(`   - ${tool.name} (${tool.source}): ${tool.description}`);
    }
  } catch (error) {
    console.error("❌ Failed to list tools:", error);
  }

  // Listen for tool changes
  languageModelTools.onDidChangeTools(() => {
    console.log("🔄 Language model tools changed");
  });

  // Store disposable for cleanup if needed
  return;
}

/**
 * Update MCP servers in the language model tools system
 */
export async function updateMcpServers(mcpServers: McpServerConfig[]): Promise<void> {
  console.log("🔄 Updating MCP servers in Language Model Tools...");
  
  // Re-initialize with new servers
  // The provider will automatically notify the tools manager
  const mcpProvider = createDefaultProvider(mcpServers);
  languageModelTools.registerMcpServerDefinitionProvider(
    "iris.default",
    mcpProvider
  );

  // Log updated tools
  try {
    const tools = await languageModelTools.getAvailableTools();
    console.log(`✅ Updated with ${tools.length} tools`);
  } catch (error) {
    console.error("❌ Failed to update tools:", error);
  }
}

/**
 * Get all available tools
 */
export async function getAvailableTools() {
  return languageModelTools.getAvailableTools();
}

/**
 * Invoke a tool by name
 */
export async function invokeTool<T = unknown>(
  toolName: string,
  input: T,
  options?: {
    tokenBudget?: number;
    countTokens?: (text: string) => Promise<number>;
    signal?: AbortSignal;
  }
) {
  return languageModelTools.invokeTool(
    toolName,
    {
      input,
      tokenizationOptions: options?.tokenBudget
        ? {
            tokenBudget: options.tokenBudget,
            countTokens: options.countTokens || (async (text) => Math.ceil(text.length / 4)),
          }
        : undefined,
    },
    options?.signal
  );
}

/**
 * Register a native tool (non-MCP)
 */
export function registerNativeTool<T = unknown>(
  name: string,
  description: string,
  invoke: (input: T, signal?: AbortSignal) => Promise<string | object>,
  options?: {
    inputSchema?: object;
    tags?: string[];
    prepareInvocation?: (options: { input: T }, signal?: AbortSignal) => Promise<{
      invocationMessage?: string;
      confirmationMessages?: {
        title: string;
        message: string;
      };
    }>;
  }
) {
  return languageModelTools.registerTool(
    name,
    {
      async invoke(invocationOptions: { input: T }, signal?: AbortSignal) {
        const result = await invoke(invocationOptions.input, signal);
        
        return {
          content: [
            {
              type: "text" as const,
              value: typeof result === "string" ? result : JSON.stringify(result, null, 2),
            },
          ],
        };
      },
      prepareInvocation: options?.prepareInvocation,
    },
    {
      description,
      inputSchema: options?.inputSchema,
      tags: options?.tags || [],
    }
  );
}

/**
 * Example: Register a simple calculator tool
 */
export function registerCalculatorExample() {
  return registerNativeTool(
    "iris_calculator",
    "Performs basic arithmetic operations",
    async (input: { operation: "add" | "subtract" | "multiply" | "divide"; a: number; b: number }) => {
      const { operation, a, b } = input;
      
      switch (operation) {
        case "add":
          return { result: a + b };
        case "subtract":
          return { result: a - b };
        case "multiply":
          return { result: a * b };
        case "divide":
          if (b === 0) throw new Error("Division by zero");
          return { result: a / b };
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
      tags: ["math", "calculator"],
    }
  );
}

export default {
  initializeLanguageModelTools,
  updateMcpServers,
  getAvailableTools,
  invokeTool,
  registerNativeTool,
  registerCalculatorExample,
};
