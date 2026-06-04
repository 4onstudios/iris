# Language Model Tools - Quick Reference

## 🚀 Quick Start

```typescript
import {
  initializeLanguageModelTools,
  getAvailableTools,
  invokeTool,
} from "./agent/tools/languageModelToolsIntegration";
import { initializeNativeTools } from "./agent/tools/nativeTools";

// Initialize
await initializeLanguageModelTools(mcpServers, workspacePath);
initializeNativeTools();

// List tools
const tools = await getAvailableTools();

// Use a tool
const result = await invokeTool("tool_name", { input: "data" });
```

## 📚 API Cheat Sheet

### Initialization

```typescript
// Main system
await initializeLanguageModelTools(mcpServers, workspacePath);

// Native tools
const disposables = initializeNativeTools();

// Update servers
await updateMcpServers(newMcpServers);
```

### Discovery

```typescript
// All tools
const tools = await getAvailableTools();

// Check if available
const exists = await isToolAvailable("tool_name");

// Get info
const info = await getToolInfo("tool_name");

// Filter by tag
const mathTools = await getToolsByTag("math");

// Filter by source
const nativeTools = await getToolsBySource("native");
const mcpTools = await getToolsBySource("mcp");
```

### Invocation

```typescript
// Basic
const result = await invokeTool("tool_name", input);

// With options
const result = await invokeTool("tool_name", input, {
  tokenBudget: 4000,
  signal: abortController.signal,
});

// Batch execution
const results = await executeAgentToolCallsBatch([
  { toolName: "tool1", toolInput: input1 },
  { toolName: "tool2", toolInput: input2 },
]);
```

### Registration

```typescript
// Register native tool
const disposable = registerNativeTool(
  "my_tool",
  "Description",
  async (input) => {
    return { result: "data" };
  },
  {
    inputSchema: {
      /* JSON schema */
    },
    tags: ["category"],
    prepareInvocation: async (input) => ({
      invocationMessage: "Processing...",
      confirmationMessages: {
        title: "Confirm",
        message: "Are you sure?",
      },
    }),
  },
);

// Clean up
disposable.dispose();
```

### Events

```typescript
// Listen for changes
const disposable = languageModelTools.onDidChangeTools(() => {
  console.log("Tools updated!");
});

// Clean up
disposable.dispose();
```

## 🛠️ Built-in Tools

### Calculator (`iris_calculator`)

```typescript
await invokeTool("iris_calculator", {
  operation: "add" | "subtract" | "multiply" | "divide",
  a: number,
  b: number,
});
// Returns: { result: number, operation: string }
```

### DateTime (`iris_datetime`)

```typescript
// Current time
await invokeTool("iris_datetime", { action: "now" });

// Format timestamp
await invokeTool("iris_datetime", {
  action: "format",
  timestamp: 1234567890,
});

// Parse date string
await invokeTool("iris_datetime", {
  action: "parse",
  format: "2024-01-01",
});
```

### JSON (`iris_json`)

```typescript
// Parse
await invokeTool("iris_json", {
  action: "parse",
  data: '{"key": "value"}',
});

// Stringify
await invokeTool("iris_json", {
  action: "stringify",
  data: { key: "value" },
  indent: 2,
});

// Validate
await invokeTool("iris_json", {
  action: "validate",
  data: '{"test": true}',
});
```

## 🔧 Common Patterns

### Error Handling

```typescript
try {
  const result = await invokeTool("tool_name", input);

  // Check for errors in content
  const errors = result.content.filter((c) => c.type === "error");
  if (errors.length > 0) {
    console.error("Tool errors:", errors);
  }

  // Process success content
  const data = result.content.filter(
    (c) => c.type === "text" || c.type === "data",
  );
} catch (error) {
  console.error("Tool invocation failed:", error);
}
```

### Timeout with AbortController

```typescript
const controller = new AbortController();
const timeoutId = setTimeout(() => controller.abort(), 5000);

try {
  const result = await invokeTool("tool_name", input, {
    signal: controller.signal,
  });
} finally {
  clearTimeout(timeoutId);
}
```

### Conditional Tool Use

```typescript
// Check before using
if (await isToolAvailable("special_tool")) {
  const result = await invokeTool("special_tool", input);
}

// Get tools with specific capability
const fileTools = await getToolsByTag("filesystem");
if (fileTools.length > 0) {
  // Use first available file tool
  const result = await invokeTool(fileTools[0].name, input);
}
```

### Dynamic Provider

```typescript
import { createDynamicProvider } from "./library/mcpServerProvider";

const dynamicProvider = createDynamicProvider();

// Register discovery function
dynamicProvider.registerDiscovery(async () => {
  // Discover servers from filesystem, API, etc.
  return await discoverServers();
});

// Register with tools manager
languageModelTools.registerMcpServerDefinitionProvider(
  "dynamic-provider",
  dynamicProvider,
);

// Notify when servers change
dynamicProvider.notifyChange();
```

## 📋 Type Reference

### LanguageModelToolInformation

```typescript
{
  name: string;           // Unique identifier
  description: string;    // For language model
  inputSchema?: object;   // JSON schema
  tags: string[];         // For categorization
  source: string;         // 'native' or 'mcp:servername'
}
```

### LanguageModelToolResult

```typescript
{
  content: Array<{
    type: "text" | "data" | "error";
    value: string;
    mimeType?: string;
  }>;
}
```

### Tool Names

```typescript
// Native: iris_{category}
"iris_calculator";
"iris_datetime";
"iris_json";

// MCP: mcp_{server}_{tool}
"mcp_filesystem_read_file";
"mcp_github_create_issue";
```

## 🎯 Best Practices

1. **Always provide schemas** for better validation
2. **Use descriptive names** following conventions
3. **Handle errors gracefully** with try-catch
4. **Clean up resources** with dispose()
5. **Tag appropriately** for filtering
6. **Document side effects** in descriptions
7. **Use confirmations** for destructive ops
8. **Cache results** when appropriate

## 🧪 Testing

```typescript
import { describe, test, expect } from "@jest/globals";

describe("My Tool", () => {
  test("should work correctly", async () => {
    const result = await invokeTool("my_tool", { input: "test" });
    expect(result.content[0].value).toContain("expected");
  });
});
```

## 📖 More Info

- Full docs: `/LANGUAGE_MODEL_TOOLS.md`
- Implementation summary: `/LANGUAGE_MODEL_TOOLS_IMPLEMENTATION.md`
- Tests: `/tests/languageModelTools.test.ts`

## 💡 Examples

### Custom File Reader Tool

```typescript
registerNativeTool(
  "iris_read_file",
  "Read file contents from workspace",
  async (input: { path: string }) => {
    const content = await fs.readFile(input.path, "utf-8");
    return {
      path: input.path,
      content,
      size: content.length,
    };
  },
  {
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "File path relative to workspace",
        },
      },
      required: ["path"],
    },
    tags: ["filesystem", "read"],
  },
);
```

### Custom API Client Tool

```typescript
registerNativeTool(
  "iris_api_fetch",
  "Fetch data from external API",
  async (input: { url: string; method?: string }) => {
    const response = await fetch(input.url, {
      method: input.method || "GET",
    });
    const data = await response.json();
    return { status: response.status, data };
  },
  {
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        method: {
          type: "string",
          enum: ["GET", "POST", "PUT", "DELETE"],
        },
      },
      required: ["url"],
    },
    tags: ["api", "network"],
  },
);
```
