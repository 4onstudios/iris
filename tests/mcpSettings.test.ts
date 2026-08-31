import {
  loadMcpServersFromStorage,
  saveMcpServersToStorage,
  MCP_SERVERS_STORAGE_KEY,
  findDuplicateMcpServerNames,
  sanitizeMcpServers,
  type McpServerConfig,
} from "../src/library/mcpSettings";

describe("mcp settings sanitization", () => {
  afterEach(() => {
    localStorage.removeItem(MCP_SERVERS_STORAGE_KEY);
  });

  it("keeps only valid server definitions", () => {
    const input = [
      {
        id: "server-1",
        name: "Filesystem",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem"],
        env: {
          NODE_ENV: "production",
          VALID_KEY_TWO: "ok",
          "bad key": "skip",
        },
        enabled: true,
      },
      {
        id: "server-2",
        name: "Invalid",
        command: "",
      },
    ];

    const result = sanitizeMcpServers(input);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject<McpServerConfig>({
      id: "server-1",
      name: "Filesystem",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem"],
      env: {},
      enabled: true,
    });

    expect(result[0].env).toEqual({
      NODE_ENV: "production",
      VALID_KEY_TWO: "ok",
    });
  });

  it("defaults enabled to true when not provided", () => {
    const result = sanitizeMcpServers([
      {
        id: "server-3",
        name: "Default Enabled",
        command: "node",
      },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].enabled).toBe(true);
  });

  it("preserves draft servers with empty command in settings storage", () => {
    const draft: McpServerConfig[] = [
      {
        id: "draft-1",
        name: "Draft MCP",
        command: "",
        args: [],
        env: {},
        enabled: true,
      },
    ];

    saveMcpServersToStorage(draft);
    const loaded = loadMcpServersFromStorage();

    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({
      id: "draft-1",
      name: "Draft MCP",
      command: "",
      enabled: true,
    });
  });

  it("normalizes full command strings into command plus args", () => {
    const result = sanitizeMcpServers([
      {
        id: "server-cmd",
        name: "Blender",
        command: "uvx blender-mcp",
        args: [],
        enabled: true,
      },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      command: "uvx",
      args: ["blender-mcp"],
    });
  });

  it("normalizes full command strings when loading drafts from storage", () => {
    saveMcpServersToStorage([
      {
        id: "draft-cmd",
        name: "Draft Blender",
        command: "uvx blender-mcp",
        args: [],
        env: {},
        enabled: true,
      },
    ]);

    const loaded = loadMcpServersFromStorage();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({
      command: "uvx",
      args: ["blender-mcp"],
    });
  });

  it("finds duplicate trimmed server names", () => {
    const duplicates = findDuplicateMcpServerNames([
      {
        id: "server-1",
        name: " Filesystem ",
        command: "node",
        args: [],
        env: {},
        enabled: true,
      },
      {
        id: "server-2",
        name: "Filesystem",
        command: "node",
        args: [],
        env: {},
        enabled: true,
      },
      {
        id: "server-3",
        name: "",
        command: "node",
        args: [],
        env: {},
        enabled: true,
      },
    ]);

    expect(duplicates).toEqual(["Filesystem"]);
  });
});
