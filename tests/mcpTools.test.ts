import {
  summarizeMcpToolError,
  validateMcpToolInput,
} from "../api/core/agent/tools/mcpTools";

describe("MCP tool helpers", () => {
  it("rejects MCP tool inputs that do not match the declared schema", () => {
    const error = validateMcpToolInput(
      "create_tree",
      {
        type: "object",
        required: ["command_type"],
        properties: {
          command_type: {
            type: "string",
            enum: ["create_tree"],
          },
          height: {
            type: "number",
          },
        },
        additionalProperties: false,
      },
      {
        action: "create_tree",
        height: 4,
      },
    );

    expect(error).toContain("Invalid arguments for MCP tool 'create_tree'");
    expect(error).toContain("command_type");
  });

  it("accepts MCP tool inputs that match the declared schema", () => {
    const error = validateMcpToolInput(
      "create_tree",
      {
        type: "object",
        required: ["command_type"],
        properties: {
          command_type: {
            type: "string",
            enum: ["create_tree"],
          },
          height: {
            type: "number",
          },
        },
        additionalProperties: false,
      },
      {
        command_type: "create_tree",
        height: 4,
      },
    );

    expect(error).toBeNull();
  });

  it("prefers structured MCP errors when available", () => {
    const error = summarizeMcpToolError({
      isError: true,
      structuredContent: {
        error: "Unknown command type: tree",
      },
      content: [
        {
          type: "text",
          text: "fallback text",
        },
      ],
    });

    expect(error).toBe("Unknown command type: tree");
  });

  it("falls back to text content for MCP errors", () => {
    const error = summarizeMcpToolError({
      isError: true,
      content: [
        {
          type: "text",
          text: "Unknown command type: tree",
        },
      ],
    });

    expect(error).toBe("Unknown command type: tree");
  });
});