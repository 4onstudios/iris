import {
  loadMcpServersFromStorage,
  saveMcpServersToStorage,
  MCP_SERVERS_STORAGE_KEY,
  findDuplicateMcpServerNames,
  normalizeMcpServerCommandLine,
  sanitizeMcpServers,
  sanitizeMcpServer,
  getStoredMcpServersForApi,
  getMcpAccessToken,
  setMcpAccessToken,
  mcpServersToJson,
  jsonToMcpServers,
  type McpServerConfig,
} from "../src/library/mcpSettings";

describe("mcp settings sanitization", () => {
  afterEach(() => {
    localStorage.removeItem(MCP_SERVERS_STORAGE_KEY);
  });

  it("maps the optional access token to a single bearer header without changing other headers", () => {
    const original = { authorization: "Basic custom", "X-Workspace": "team" };
    const headers = setMcpAccessToken(original, " example-token ");
    expect(getMcpAccessToken(headers)).toBe("example-token");
    expect(Object.keys(headers)).toEqual(["X-Workspace", "Authorization"]);
    expect(original.authorization).toBe("Basic custom");
    expect(setMcpAccessToken(headers, "")).toEqual({ "X-Workspace": "team" });
    expect(getMcpAccessToken({ AUTHORIZATION: "bearer imported-token" })).toBe("imported-token");
    expect(getMcpAccessToken(original)).toBe("");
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

  it("preserves imported JSON command fields atomically", () => {
    const result = sanitizeMcpServers([
      {
        id: "server-cmd",
        name: "Windows Node",
        command: "C:\\Program Files\\nodejs\\node.exe",
        args: ["server.js"],
        enabled: true,
      },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      command: "C:\\Program Files\\nodejs\\node.exe",
      args: ["server.js"],
    });
  });

  it("accepts standard remote HTTP configs and maps disabled to enabled", () => {
    const result = sanitizeMcpServers([
      {
        name: "miro-mcp",
        url: "https://mcp.miro.com/",
        disabled: false,
        autoApprove: [],
        headers: {
          Authorization: "Bearer token",
          "invalid header": "ignored",
        },
      },
      {
        name: "disabled-remote",
        url: "https://example.com/mcp",
        disabled: true,
      },
    ]);

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      name: "miro-mcp",
      command: "",
      url: "https://mcp.miro.com/",
      enabled: true,
      headers: { Authorization: "Bearer token" },
    });

    expect(result[1].enabled).toBe(false);
  });

  it("persists the remote transport choice and defaults old server settings to Streamable HTTP", () => {
    const result = sanitizeMcpServers([
      { name: "legacy", url: "https://example.com/sse", transport: "sse" },
      { name: "modern", url: "https://example.com/mcp" },
      { name: "invalid", url: "https://example.com/mcp", transport: "websocket" },
    ]);

    expect(result).toHaveLength(2);
    expect(result[0].transport).toBe("sse");
    expect(result[1].transport).toBe("streamable-http");
  });

  it("preserves the remote transport through the settings JSON editor round trip", () => {
    const servers = sanitizeMcpServers([
      {
        id: "legacy",
        name: "legacy",
        url: "https://example.com/sse",
        transport: "sse",
      },
    ]);

    const exported = mcpServersToJson(servers);
    const imported = jsonToMcpServers(exported, servers);

    expect(JSON.parse(exported).mcpServers.legacy.type).toBe("sse");
    expect(JSON.parse(exported).mcpServers.legacy).not.toHaveProperty("transport");
    expect(imported).toMatchObject([
      { id: "legacy", name: "legacy", url: "https://example.com/sse", transport: "sse" },
    ]);
  });

  it("imports standard MCP type values and rejects conflicting transport declarations", () => {
    expect(jsonToMcpServers(JSON.stringify({
      mcpServers: {
        legacy: { url: "https://example.com/sse", type: "sse" },
        modern: { url: "https://example.com/mcp", type: "http" },
      },
    }))).toMatchObject([
      { name: "legacy", transport: "sse" },
      { name: "modern", transport: "streamable-http" },
    ]);

    expect(() => jsonToMcpServers(JSON.stringify({
      mcpServers: {
        invalid: {
          url: "https://example.com/mcp",
          type: "http",
          transport: "sse",
        },
      },
    }))).toThrow(
      "Server \"invalid\" has an unsupported or conflicting remote transport. Use type \"http\" or \"sse\", and ensure it agrees with transport if both are provided.",
    );
  });

  it("does not persist or inject OAuth credentials into MCP settings", () => {
    localStorage.setItem(
      MCP_SERVERS_STORAGE_KEY,
      JSON.stringify([
        {
          id: "miro",
          name: "miro-mcp",
          command: "",
          url: "https://mcp.miro.com/",
          args: [],
          env: {},
          headers: { "X-Workspace": "team-1" },
          oauthAccessToken: "legacy-token",
          enabled: true,
        },
      ]),
    );

    expect(loadMcpServersFromStorage()[0]).not.toHaveProperty("oauthAccessToken");
    expect(localStorage.getItem(MCP_SERVERS_STORAGE_KEY)).not.toContain("legacy-token");
    expect(getStoredMcpServersForApi()?.[0]).toMatchObject({
      headers: { "X-Workspace": "team-1" },
    });
  });

  it("rejects unsupported or ambiguous MCP transport configs", () => {
    expect(sanitizeMcpServers([
      { name: "bad-scheme", url: "file:///tmp/mcp" },
      { name: "ambiguous", command: "npx", url: "https://example.com/mcp" },
    ])).toEqual([]);
  });

  it("preserves command fields when loading drafts from storage", () => {
    saveMcpServersToStorage([
      {
        id: "draft-cmd",
        name: "Draft Windows Node",
        command: "C:\\Program Files\\nodejs\\node.exe",
        args: [],
        env: {},
        enabled: true,
      },
    ]);

    const loaded = loadMcpServersFromStorage();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({
      command: "C:\\Program Files\\nodejs\\node.exe",
      args: [],
    });
  });

  it("normalizes full command strings through the form command-line path", () => {
    expect(normalizeMcpServerCommandLine("uvx blender-mcp", [])).toEqual({
      command: "uvx",
      args: ["blender-mcp"],
    });

    expect(
      normalizeMcpServerCommandLine("\"C:\\Program Files\\nodejs\\node.exe\" server.js", ["--verbose"]),
    ).toEqual({
      command: "C:\\Program Files\\nodejs\\node.exe",
      args: ["server.js", "--verbose"],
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

  it("assigns unique collision-safe ids to drafts without id or name", () => {
    const drafts = [
      {
        command: "",
      },
      {
        command: "",
      },
    ];

    saveMcpServersToStorage(drafts as McpServerConfig[]);
    const loaded = loadMcpServersFromStorage();

    expect(loaded).toHaveLength(2);
    expect(loaded[0].id).not.toEqual(loaded[1].id);
    expect(loaded[0].name).toEqual("New MCP Server");
    expect(loaded[1].name).toEqual("New MCP Server");
  });

  it("disambiguates fallback IDs when multiple servers share the same name or collide with an explicit ID", () => {
    const input = [
      {
        id: "duplicate-name",
        name: "First Server",
        command: "node",
      },
      {
        name: "duplicate-name",
        command: "python",
      },
      {
        name: "duplicate-name",
        command: "ruby",
      },
    ];

    const result = sanitizeMcpServers(input);

    expect(result).toHaveLength(3);
    expect(result[0].id).toBe("duplicate-name");
    expect(result[1].id).toBe("duplicate-name-1");
    expect(result[2].id).toBe("duplicate-name-2");
  });

  it("returns undefined from getStoredMcpServersForApi when no servers exist in storage", () => {
    expect(getStoredMcpServersForApi()).toBeUndefined();

    saveMcpServersToStorage([
      {
        id: "s1",
        name: "Server 1",
        command: "node",
        enabled: true,
      } as McpServerConfig,
    ]);

    expect(getStoredMcpServersForApi()).toEqual([
      expect.objectContaining({ id: "s1", name: "Server 1" }),
    ]);
  });

  it("generates a fallback timestamp ID for standalone sanitizeMcpServer calls without seenIds", () => {
    const server = sanitizeMcpServer({ name: "StandaloneServer", command: "node" });
    expect(server).not.toBeNull();
    expect(server!.id).not.toBe("StandaloneServer");
    expect(server!.id).toMatch(/^mcp-\d+-0$/);
  });

  it("serializes an explicit empty array when every stored server is disabled", () => {
    saveMcpServersToStorage([{
      id: "disabled", name: "Disabled", command: "node",
      args: [], env: {}, enabled: false,
    }]);
    expect(getStoredMcpServersForApi()).toEqual([]);
    expect(JSON.stringify({ mcpServers: getStoredMcpServersForApi() }))
      .toBe("{\"mcpServers\":[]}");
  });
});
