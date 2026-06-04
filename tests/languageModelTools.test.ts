/**
 * Tests for Language Model Tools Integration
 */

import { describe, test, expect, beforeEach, afterEach, jest } from "@jest/globals";
import { languageModelTools } from "../src/library/languageModelTools";
import {
  initializeLanguageModelTools,
  updateMcpServers,
  getAvailableTools,
  invokeTool,
  registerNativeTool,
} from "../src/agent/tools/languageModelToolsIntegration";
import { initializeNativeTools, disposeNativeTools } from "../src/agent/tools/nativeTools";
import type { McpServerConfig } from "../src/library/mcpSettings";

// Mock MCP tools module
jest.mock("../src/agent/tools/mcpTools", () => ({
  listMcpServerTools: jest.fn(async (server: McpServerConfig) => {
    if (server.name === "test-server") {
      return [
        {
          name: "test_tool",
          description: "A test MCP tool",
          inputSchema: {
            type: "object",
            properties: {
              message: { type: "string" },
            },
            required: ["message"],
          },
        },
      ];
    }
    return [];
  }),
  executeMcpToolByKey: jest.fn(async (servers, workspacePath, toolKey, input) => {
    return {
      success: true,
      server: "test-server",
      tool: "test_tool",
      content: [
        {
          type: "text",
          text: `Echo: ${(input as { message: string }).message}`,
        },
      ],
    };
  }),
  toMcpToolKey: jest.fn((serverName: string, toolName: string) => {
    return `mcp_${serverName.replace(/[^a-zA-Z0-9_]+/g, "_")}_${toolName}`;
  }),
}));

describe("Language Model Tools Integration", () => {
  const testMcpServers: McpServerConfig[] = [
    {
      id: "test-1",
      name: "test-server",
      command: "node",
      args: ["test-server.js"],
      env: {},
      enabled: true,
    },
  ];

  beforeEach(() => {
    languageModelTools.setWorkspacePath("/test/workspace");
  });

  afterEach(() => {
    // Clean up any registered tools
    languageModelTools.setWorkspacePath(null);
  });

  test("should initialize language model tools system", async () => {
    await initializeLanguageModelTools(testMcpServers, "/test/workspace");

    const tools = await getAvailableTools();
    expect(tools.length).toBeGreaterThan(0);
  });

  test("should register native tools", async () => {
    const disposable = registerNativeTool(
      "test_native_tool",
      "A test native tool",
      async (input: { value: string }) => {
        return { result: `Processed: ${input.value}` };
      },
      {
        inputSchema: {
          type: "object",
          properties: {
            value: { type: "string" },
          },
          required: ["value"],
        },
        tags: ["test"],
      }
    );

    const tools = await getAvailableTools();
    const nativeTool = tools.find((t) => t.name === "test_native_tool");
    
    expect(nativeTool).toBeDefined();
    expect(nativeTool?.description).toBe("A test native tool");
    expect(nativeTool?.source).toBe("native");

    disposable.dispose();
  });

  test("should invoke native tool", async () => {
    const disposable = registerNativeTool(
      "test_echo",
      "Echoes input",
      async (input: { message: string }) => {
        return { echo: input.message };
      }
    );

    const result = await invokeTool("test_echo", { message: "Hello, World!" });
    
    expect(result.content).toBeDefined();
    expect(result.content[0].type).toBe("text");
    expect(result.content[0].value).toContain("Hello, World!");

    disposable.dispose();
  });

  test("should list MCP tools", async () => {
    await initializeLanguageModelTools(testMcpServers, "/test/workspace");

    const tools = await getAvailableTools();
    const mcpTool = tools.find((t) => t.source.startsWith("mcp:"));
    
    expect(mcpTool).toBeDefined();
    expect(mcpTool?.name).toContain("mcp_");
    expect(mcpTool?.tags).toContain("mcp");
  });

  test("should invoke MCP tool", async () => {
    await initializeLanguageModelTools(testMcpServers, "/test/workspace");

    const result = await invokeTool("mcp_test_server_test_tool", {
      message: "Test message",
    });

    expect(result.content).toBeDefined();
    expect(result.content.length).toBeGreaterThan(0);
  });

  test("should update MCP servers", async () => {
    await initializeLanguageModelTools(testMcpServers, "/test/workspace");

    const initialTools = await getAvailableTools();
    const initialCount = initialTools.length;

    const newServers: McpServerConfig[] = [
      ...testMcpServers,
      {
        id: "test-2",
        name: "another-server",
        command: "node",
        args: ["another.js"],
        env: {},
        enabled: true,
      },
    ];

    await updateMcpServers(newServers);

    const updatedTools = await getAvailableTools();
    expect(updatedTools.length).toBeGreaterThanOrEqual(initialCount);
  });

  test("should handle tool invocation errors gracefully", async () => {
    const disposable = registerNativeTool(
      "test_error",
      "Throws an error",
      async () => {
        throw new Error("Test error");
      }
    );

    await expect(invokeTool("test_error", {})).rejects.toThrow("Test error");

    disposable.dispose();
  });

  test("should throw error for non-existent tool", async () => {
    await expect(invokeTool("non_existent_tool", {})).rejects.toThrow(
      "Tool 'non_existent_tool' not found"
    );
  });
});

describe("Native Tools", () => {
  let disposables: ReturnType<typeof initializeNativeTools>;

  beforeEach(() => {
    disposables = initializeNativeTools();
  });

  afterEach(() => {
    disposeNativeTools(disposables);
  });

  test("should register calculator tool", async () => {
    const tools = await getAvailableTools();
    const calculator = tools.find((t) => t.name === "iris_calculator");
    
    expect(calculator).toBeDefined();
    expect(calculator?.description).toContain("arithmetic");
  });

  test("should perform calculator operations", async () => {
    const addResult = await invokeTool("iris_calculator", {
      operation: "add",
      a: 5,
      b: 3,
    });
    
    expect(addResult.content[0].value).toContain("8");

    const multiplyResult = await invokeTool("iris_calculator", {
      operation: "multiply",
      a: 4,
      b: 7,
    });
    
    expect(multiplyResult.content[0].value).toContain("28");
  });

  test("should handle division by zero", async () => {
    await expect(
      invokeTool("iris_calculator", {
        operation: "divide",
        a: 10,
        b: 0,
      })
    ).rejects.toThrow("Division by zero");
  });

  test("should register datetime tool", async () => {
    const tools = await getAvailableTools();
    const datetime = tools.find((t) => t.name === "iris_datetime");
    
    expect(datetime).toBeDefined();
    expect(datetime?.tags).toContain("datetime");
  });

  test("should get current datetime", async () => {
    const result = await invokeTool("iris_datetime", { action: "now" });
    
    expect(result.content[0].value).toContain("timestamp");
    expect(result.content[0].value).toContain("iso");
  });

  test("should register JSON tool", async () => {
    const tools = await getAvailableTools();
    const jsonTool = tools.find((t) => t.name === "iris_json");
    
    expect(jsonTool).toBeDefined();
    expect(jsonTool?.tags).toContain("json");
  });

  test("should parse JSON", async () => {
    const result = await invokeTool("iris_json", {
      action: "parse",
      data: '{"key": "value"}',
    });
    
    expect(result.content[0].value).toContain("success");
    expect(result.content[0].value).toContain("true");
  });

  test("should stringify JSON", async () => {
    const result = await invokeTool("iris_json", {
      action: "stringify",
      data: { key: "value" },
      indent: 2,
    });
    
    expect(result.content[0].value).toContain("success");
    expect(result.content[0].value).toContain("key");
  });

  test("should validate JSON", async () => {
    const validResult = await invokeTool("iris_json", {
      action: "validate",
      data: '{"valid": true}',
    });
    
    expect(validResult.content[0].value).toContain("valid");

    const invalidResult = await invokeTool("iris_json", {
      action: "validate",
      data: '{invalid json}',
    });
    
    expect(invalidResult.content[0].value).toContain("false");
  });
});

describe("Language Model Tools Manager", () => {  const testMcpServers: McpServerConfig[] = [
    {
      id: "test-1",
      name: "test-server",
      command: "node",
      args: ["test-server.js"],
      env: {},
      enabled: true,
    },
  ];
  test("should notify listeners on tool changes", async () => {
    let changeCount = 0;
    const disposable = languageModelTools.onDidChangeTools(() => {
      changeCount++;
    });

    const toolDisposable = registerNativeTool(
      "test_change_listener",
      "Test tool",
      async () => ({ result: "test" })
    );

    expect(changeCount).toBe(1);

    toolDisposable.dispose();
    expect(changeCount).toBe(2);

    disposable.dispose();
  });

  test("should handle multiple MCP providers", async () => {
    await initializeLanguageModelTools(testMcpServers, "/test/workspace");

    const additionalServers: McpServerConfig[] = [
      {
        id: "additional-1",
        name: "additional-server",
        command: "node",
        args: ["additional.js"],
        env: {},
        enabled: true,
      },
    ];

    await updateMcpServers(additionalServers);

    const tools = await getAvailableTools();
    expect(tools.length).toBeGreaterThan(0);
  });

  test("should filter disabled MCP servers", async () => {
    const serversWithDisabled: McpServerConfig[] = [
      ...testMcpServers,
      {
        id: "disabled-1",
        name: "disabled-server",
        command: "node",
        args: ["disabled.js"],
        env: {},
        enabled: false,
      },
    ];

    await initializeLanguageModelTools(serversWithDisabled, "/test/workspace");

    const tools = await getAvailableTools();
    const disabledTools = tools.filter((t) => t.source.includes("disabled-server"));
    
    expect(disabledTools.length).toBe(0);
  });
});
