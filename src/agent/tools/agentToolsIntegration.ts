/**
 * Example integration of Language Model Tools with the Agent API
 * This shows how to use the language model tools system in your agent code
 */

import {
  initializeLanguageModelTools,
  getAvailableTools,
  invokeTool,
} from "../agent/tools/languageModelToolsIntegration";
import { initializeNativeTools } from "../agent/tools/nativeTools";
import type { McpServerConfig } from "../library/mcpSettings";

/**
 * Initialize language model tools on agent startup
 */
export async function initializeAgentTools(
  mcpServers: McpServerConfig[],
  workspacePath: string
): Promise<void> {
  console.log("🚀 Initializing Agent Tools...");

  // Initialize the language model tools system
  await initializeLanguageModelTools(mcpServers, workspacePath);

  // Initialize native tools
  const nativeToolsDisposables = initializeNativeTools();

  // Log available tools
  const tools = await getAvailableTools();
  console.log(`✅ Agent initialized with ${tools.length} tools:`);
  
  // Group tools by source
  const toolsBySource = tools.reduce((acc, tool) => {
    const source = tool.source.startsWith("mcp:") ? "MCP" : "Native";
    if (!acc[source]) acc[source] = [];
    acc[source].push(tool);
    return acc;
  }, {} as Record<string, typeof tools>);

  for (const [source, sourceTools] of Object.entries(toolsBySource)) {
    console.log(`  ${source}: ${sourceTools.length} tools`);
    for (const tool of sourceTools) {
      console.log(`    - ${tool.name}`);
    }
  }

  return;
}

/**
 * Format tools for agent prompt
 * Converts tool definitions to the format expected by the language model
 */
export async function getToolsForAgentPrompt(): Promise<
  Array<{
    name: string;
    description: string;
    input_schema: object;
  }>
> {
  const tools = await getAvailableTools();

  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema || {
      type: "object",
      properties: {},
    },
  }));
}

/**
 * Execute a tool call from the agent
 */
export async function executeAgentToolCall(
  toolName: string,
  toolInput: unknown,
  options?: {
    signal?: AbortSignal;
    timeout?: number;
  }
): Promise<{
  success: boolean;
  content: string;
  error?: string;
}> {
  try {
    console.log(`🔧 Executing tool: ${toolName}`);
    console.log(`   Input:`, JSON.stringify(toolInput, null, 2));

    const startTime = Date.now();

    const result = await invokeTool(toolName, toolInput, {
      signal: options?.signal,
      tokenBudget: 4000,
    });

    const duration = Date.now() - startTime;
    console.log(`✅ Tool executed in ${duration}ms`);

    // Extract text content
    const textContent = result.content
      .filter((c) => c.type === "text" || c.type === "data")
      .map((c) => c.value)
      .join("\n\n");

    // Check for errors
    const errors = result.content
      .filter((c) => c.type === "error")
      .map((c) => c.value);

    if (errors.length > 0) {
      return {
        success: false,
        content: textContent,
        error: errors.join("\n"),
      };
    }

    return {
      success: true,
      content: textContent,
    };
  } catch (error) {
    console.error(`❌ Tool execution failed:`, error);

    return {
      success: false,
      content: "",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Execute multiple tool calls in parallel
 */
export async function executeAgentToolCallsBatch(
  calls: Array<{
    toolName: string;
    toolInput: unknown;
  }>,
  options?: {
    signal?: AbortSignal;
    maxParallel?: number;
  }
): Promise<
  Array<{
    toolName: string;
    success: boolean;
    content: string;
    error?: string;
  }>
> {
  const maxParallel = options?.maxParallel || 5;
  const results: Awaited<ReturnType<typeof executeAgentToolCall>>[] = [];

  // Process in batches
  for (let i = 0; i < calls.length; i += maxParallel) {
    const batch = calls.slice(i, i + maxParallel);

    const batchResults = await Promise.all(
      batch.map(({ toolName, toolInput }) =>
        executeAgentToolCall(toolName, toolInput, options)
      )
    );

    results.push(...batchResults);
  }

  return results.map((result, index) => ({
    toolName: calls[index].toolName,
    ...result,
  }));
}

/**
 * Check if a specific tool is available
 */
export async function isToolAvailable(toolName: string): Promise<boolean> {
  const tools = await getAvailableTools();
  return tools.some((tool) => tool.name === toolName);
}

/**
 * Get tool information by name
 */
export async function getToolInfo(toolName: string) {
  const tools = await getAvailableTools();
  return tools.find((tool) => tool.name === toolName);
}

/**
 * Filter tools by tag
 */
export async function getToolsByTag(tag: string) {
  const tools = await getAvailableTools();
  return tools.filter((tool) => tool.tags.includes(tag));
}

/**
 * Filter tools by source
 */
export async function getToolsBySource(source: string) {
  const tools = await getAvailableTools();
  
  if (source === "native") {
    return tools.filter((tool) => tool.source === "native");
  } else if (source === "mcp") {
    return tools.filter((tool) => tool.source.startsWith("mcp:"));
  } else if (source.startsWith("mcp:")) {
    return tools.filter((tool) => tool.source === source);
  }
  
  return [];
}

/**
 * Example: Format tool results for chat response
 */
export function formatToolResultForChat(
  toolName: string,
  result: {
    success: boolean;
    content: string;
    error?: string;
  }
): string {
  if (!result.success) {
    return `❌ Tool "${toolName}" failed: ${result.error}`;
  }

  return `✅ Tool "${toolName}" completed:\n\n${result.content}`;
}

/**
 * Example: Handle tool use in agent conversation
 */
export async function handleAgentToolUse(
  toolName: string,
  toolInput: unknown,
  conversationId: string
): Promise<string> {
  // Log tool use for analytics
  console.log(`[${conversationId}] Tool use: ${toolName}`);

  // Execute the tool
  const result = await executeAgentToolCall(toolName, toolInput);

  // Format for response
  const formattedResult = formatToolResultForChat(toolName, result);

  // Log result
  console.log(`[${conversationId}] Tool result: ${result.success ? "success" : "failure"}`);

  return formattedResult;
}

export default {
  initializeAgentTools,
  getToolsForAgentPrompt,
  executeAgentToolCall,
  executeAgentToolCallsBatch,
  isToolAvailable,
  getToolInfo,
  getToolsByTag,
  getToolsBySource,
  formatToolResultForChat,
  handleAgentToolUse,
};
