# Language Model Tools Integration

This document describes the Language Model Tools system for Iris, which provides a VS Code-compatible API for registering and invoking tools from language models.

## Overview

The Language Model Tools system provides:

- **Native Tool Registration**: Register JavaScript/TypeScript functions as tools
- **MCP Server Integration**: Automatically discover and use MCP server tools
- **Unified API**: Single interface for both native and MCP tools
- **Dynamic Discovery**: Tools update automatically when servers change
- **Type Safety**: Full TypeScript support with schema validation

## Architecture

```
┌─────────────────────────────────────────────────┐
│         Language Model Tools Manager             │
│  (languageModelTools.ts)                        │
│                                                  │
│  - Tool Registry (Native + MCP)                 │
│  - Tool Invocation                              │
│  - Change Notifications                         │
└──────────────┬──────────────────┬───────────────┘
               │                  │
       ┌───────▼────────┐  ┌─────▼──────────────┐
       │  Native Tools  │  │  MCP Server        │
       │  Registry      │  │  Providers         │
       │                │  │                    │
       │  - Calculator  │  │  - Default         │
       │  - DateTime    │  │    Provider        │
       │  - JSON Utils  │  │  - Dynamic         │
       │  - Custom...   │  │    Provider        │
       └────────────────┘  └─────┬──────────────┘
                                 │
                          ┌──────▼─────────┐
                          │  MCP Servers   │
                          │                │
                          │  - Discovery   │
                          │  - Execution   │
                          │  - Validation  │
                          └────────────────┘
```

## Core Components

### 1. Language Model Tools Manager (`languageModelTools.ts`)

The central manager for all tools. Provides:

```typescript
// Singleton instance
import { languageModelTools } from "./library/languageModelTools";

// Register a native tool
const disposable = languageModelTools.registerTool(
  "my_tool",
  toolImplementation,
  {
    description: "Does something useful",
    inputSchema: {
      /* JSON schema */
    },
    tags: ["utility"],
  },
);

// Register an MCP provider
const mcpDisposable = languageModelTools.registerMcpServerDefinitionProvider(
  "my-provider-id",
  myProvider,
);

// Get all available tools
const tools = await languageModelTools.getAvailableTools();

// Invoke a tool
const result = await languageModelTools.invokeTool("tool_name", {
  input: {
    /* tool input */
  },
});

// Listen for changes
const changeDisposable = languageModelTools.onDidChangeTools(() => {
  console.log("Tools changed!");
});
```

### 2. MCP Server Providers (`mcpServerProvider.ts`)

Provide MCP servers dynamically:

```typescript
import {
  createDefaultProvider,
  createDynamicProvider,
} from "./library/mcpServerProvider";

// Default provider (from config)
const provider = createDefaultProvider(mcpServers);

// Dynamic provider (with discovery functions)
const dynamicProvider = createDynamicProvider();
dynamicProvider.registerDiscovery(async () => {
  // Discover servers from filesystem, API, etc.
  return discoveredServers;
});
```

### 3. Integration Layer (`languageModelToolsIntegration.ts`)

High-level API for common operations:

```typescript
import {
  initializeLanguageModelTools,
  registerNativeTool,
  invokeTool,
  getAvailableTools,
} from "./agent/tools/languageModelToolsIntegration";

// Initialize the system
await initializeLanguageModelTools(mcpServers, workspacePath);

// Register a custom tool
const disposable = registerNativeTool(
  "my_custom_tool",
  "Description of what it does",
  async (input) => {
    // Tool implementation
    return { result: "success" };
  },
  {
    inputSchema: {
      /* JSON schema */
    },
    tags: ["custom"],
  },
);

// Use a tool
const result = await invokeTool("my_custom_tool", { key: "value" });
```

### 4. Native Tools (`nativeTools.ts`)

Built-in tools that come with Iris:

```typescript
import {
  initializeNativeTools,
  disposeNativeTools,
} from "./agent/tools/nativeTools";

// Initialize all native tools
const disposables = initializeNativeTools();

// Later, clean up
disposeNativeTools(disposables);
```

#### Available Native Tools

1. **iris_calculator**: Basic arithmetic operations

   ```typescript
   await invokeTool("iris_calculator", {
     operation: "add",
     a: 5,
     b: 3,
   }); // Returns: { result: 8 }
   ```

2. **iris_datetime**: Date/time operations

   ```typescript
   await invokeTool("iris_datetime", {
     action: "now",
   }); // Returns current timestamp and formatted dates
   ```

3. **iris_json**: JSON manipulation
   ```typescript
   await invokeTool("iris_json", {
     action: "parse",
     data: '{"key": "value"}',
   }); // Parses and validates JSON
   ```

## Usage Examples

### Initializing the System

```typescript
import {
  initializeLanguageModelTools,
  initializeNativeTools,
} from "./agent/tools";

// In your application startup
async function initTools() {
  // Get MCP servers from settings
  const mcpServers = await loadMcpServers();
  const workspacePath = "/path/to/workspace";

  // Initialize language model tools
  await initializeLanguageModelTools(mcpServers, workspacePath);

  // Initialize native tools
  const nativeToolsDisposables = initializeNativeTools();

  // List all available tools
  const tools = await getAvailableTools();
  console.log(`Available tools: ${tools.length}`);
  for (const tool of tools) {
    console.log(`  - ${tool.name}: ${tool.description}`);
  }
}
```

### Registering a Custom Native Tool

```typescript
import { registerNativeTool } from "./agent/tools/languageModelToolsIntegration";

// Simple tool
const simpleDisposable = registerNativeTool(
  "weather_lookup",
  "Get current weather for a location",
  async (input: { location: string }) => {
    const weather = await fetchWeather(input.location);
    return { temperature: weather.temp, conditions: weather.desc };
  },
);

// Tool with schema and confirmation
const complexDisposable = registerNativeTool(
  "file_delete",
  "Delete a file from the workspace",
  async (input: { path: string }) => {
    await fs.unlink(input.path);
    return { success: true, path: input.path };
  },
  {
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Path to the file to delete",
        },
      },
      required: ["path"],
    },
    tags: ["filesystem", "destructive"],
    prepareInvocation: async (input) => ({
      confirmationMessages: {
        title: "Delete File",
        message: `Are you sure you want to delete ${input.path}?`,
      },
    }),
  },
);
```

### Using MCP Server Tools

```typescript
// MCP tools are automatically discovered
const tools = await getAvailableTools();

// Find MCP tools
const mcpTools = tools.filter((t) => t.source.startsWith("mcp:"));

// Invoke an MCP tool
const result = await invokeTool("mcp_myserver_mytool", {
  param1: "value1",
  param2: "value2",
});

console.log("Result:", result.content);
```

### Dynamic Server Updates

```typescript
import { updateMcpServers } from "./agent/tools/languageModelToolsIntegration";

// When user adds/removes/enables/disables servers
async function onServersChanged(newServers: McpServerConfig[]) {
  await updateMcpServers(newServers);

  // Tools list will automatically update
  const tools = await getAvailableTools();
  console.log(`Now have ${tools.length} tools`);
}
```

### Listening for Tool Changes

```typescript
import { languageModelTools } from "./library/languageModelTools";

// Listen for any changes to available tools
const disposable = languageModelTools.onDidChangeTools(async () => {
  const tools = await languageModelTools.getAvailableTools();
  console.log(`Tools updated: ${tools.length} available`);

  // Update UI, refresh cache, etc.
  refreshToolsUI(tools);
});

// Later: clean up
disposable.dispose();
```

## Type Definitions

### LanguageModelToolInformation

```typescript
interface LanguageModelToolInformation {
  readonly name: string; // Unique identifier
  readonly description: string; // For language model
  readonly inputSchema?: object; // JSON schema
  readonly tags: readonly string[]; // For categorization
  readonly source: string; // 'native' or 'mcp:servername'
}
```

### LanguageModelToolResult

```typescript
interface LanguageModelToolResult {
  content: Array<{
    type: "text" | "data" | "error";
    value: string;
    mimeType?: string;
  }>;
}
```

### McpServerDefinitionProvider

```typescript
interface McpServerDefinitionProvider {
  provideMcpServerDefinitions(signal?: AbortSignal): Promise<McpServerConfig[]>;
  resolveMcpServerDefinition?(
    server: McpServerConfig,
    signal?: AbortSignal,
  ): Promise<McpServerConfig>;
  onDidChangeMcpServerDefinitions?(listener: () => void): () => void;
}
```

## Tool Naming Conventions

### Native Tools

- Format: `iris_{category}_{action}` or `iris_{toolname}`
- Examples: `iris_calculator`, `iris_datetime`, `iris_json`

### MCP Tools

- Format: `mcp_{servername}_{toolname}`
- Characters are sanitized (non-alphanumeric → underscore)
- Examples: `mcp_filesystem_read_file`, `mcp_github_create_issue`

## Integration with Agent API

In your agent code:

```typescript
import {
  getAvailableTools,
  invokeTool,
} from "./agent/tools/languageModelToolsIntegration";

async function handleToolCall(toolName: string, args: unknown) {
  try {
    const result = await invokeTool(toolName, args, {
      tokenBudget: 4000,
      signal: abortSignal,
    });

    return result.content.map((c) => c.value).join("\n");
  } catch (error) {
    console.error("Tool invocation failed:", error);
    throw error;
  }
}

async function getToolsForPrompt() {
  const tools = await getAvailableTools();

  // Format for language model prompt
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  }));
}
```

## Testing

Run tests with:

```bash
npm test tests/languageModelTools.test.ts
```

Tests cover:

- Tool registration and discovery
- Tool invocation (native and MCP)
- Provider lifecycle
- Change notifications
- Error handling
- Schema validation

## Best Practices

1. **Always provide schemas**: Include inputSchema for better validation and documentation
2. **Use descriptive names**: Tool names should be clear and follow conventions
3. **Handle errors gracefully**: Tools should catch and return meaningful errors
4. **Clean up resources**: Always call dispose() on returned disposables
5. **Tag appropriately**: Use tags for filtering and categorization
6. **Document side effects**: If a tool modifies state, note it in the description
7. **Consider confirmation**: For destructive operations, use prepareInvocation
8. **Cache appropriately**: The manager caches MCP server lists automatically

## Performance Considerations

- **MCP Discovery**: Server tool listing happens on-demand and is cached
- **Change Events**: Debounce change listeners if you have expensive reactions
- **Parallel Invocation**: Tools can be invoked in parallel (each gets its own connection)
- **Timeout Handling**: MCP operations timeout after 20 seconds (configurable)

## Error Handling

```typescript
try {
  const result = await invokeTool("my_tool", input);

  // Check for error content
  const errors = result.content.filter((c) => c.type === "error");
  if (errors.length > 0) {
    console.error("Tool returned errors:", errors);
  }

  // Process successful content
  const data = result.content.filter(
    (c) => c.type === "text" || c.type === "data",
  );
} catch (error) {
  // Tool invocation failed completely
  console.error("Failed to invoke tool:", error);
}
```

## Future Enhancements

- [ ] Tool usage analytics and telemetry
- [ ] Rate limiting and quota management
- [ ] Tool permission system
- [ ] Streaming tool results
- [ ] Tool composition (chaining tools)
- [ ] Visual tool builder UI
- [ ] Tool marketplace/sharing

## See Also

- [MCP Protocol Documentation](../KNOWLEDGE_GRAPH_INTEGRATION.md)
- [Agent Capabilities](../AGENT_CAPABILITIES.md)
- [Tool Development Guide](./TOOL_DEVELOPMENT.md)
