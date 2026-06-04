import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import os from "os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  StdioClientTransport,
  type StdioServerParameters,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import type { McpServerConfig } from "../../library/mcpSettings";

const MCP_TIMEOUT_MS = 20000;

type McpToolDefinition = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export type McpToolSummary = {
  name: string;
  description?: string;
};

const safeToolToken = (value: string): string =>
  value.replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80);

const buildAugmentedPath = (): string => {
  const home = process.env.HOME || os.homedir() || "";
  const currentPath = process.env.PATH || "";
  const pathParts = [
    currentPath,
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    home ? `${home}/.local/bin` : "",
    home ? `${home}/.cargo/bin` : "",
  ].filter(Boolean);

  return Array.from(new Set(pathParts.join(":").split(":"))).join(":");
};

const splitCommandString = (value: string): string[] => {
  const parts: string[] = [];
  const regex = /[^\s"']+|"([^"]*)"|'([^']*)'/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(value)) !== null) {
    parts.push(match[1] ?? match[2] ?? match[0]);
  }

  return parts;
};

const normalizeCommandAndArgs = (
  command: string,
  args: string[],
): { command: string; args: string[] } => {
  const commandParts = splitCommandString(command.trim());

  if (commandParts.length === 0) {
    return { command: command.trim(), args: [...args] };
  }

  const normalizedCommand = commandParts[0];
  const inlineArgs = commandParts.slice(1);

  return {
    command: normalizedCommand,
    args: [...inlineArgs, ...args],
  };
};

type CommandCandidate = {
  command: string;
  prependArgs?: string[];
};

const shellEscape = (value: string): string => `'${value.replace(/'/g, `'"'"'`)}'`;

const toShellCommand = (command: string, args: string[]): string =>
  [command, ...args].map((part) => shellEscape(part)).join(" ");

const getCommandCandidates = (command: string): CommandCandidate[] => {
  const base = command.trim();
  if (!base) return [];

  const candidates: CommandCandidate[] = [{ command: base }];
  if (base === "npx") {
    candidates.push(
      { command: "/opt/homebrew/bin/npx" },
      { command: "/usr/local/bin/npx" },
      { command: "/usr/bin/npx" },
    );
  }

  if (base === "uvx") {
    const home = process.env.HOME || os.homedir() || "";
    candidates.push(
      { command: "/opt/homebrew/bin/uvx" },
      { command: "/usr/local/bin/uvx" },
      { command: "/usr/bin/uvx" },
      ...(home ? [{ command: `${home}/.cargo/bin/uvx` }] : []),
      ...(home ? [{ command: `${home}/.local/bin/uvx` }] : []),
      { command: "uv", prependArgs: ["x"] },
      { command: "/opt/homebrew/bin/uv", prependArgs: ["x"] },
      { command: "/usr/local/bin/uv", prependArgs: ["x"] },
      ...(home ? [{ command: `${home}/.cargo/bin/uv`, prependArgs: ["x"] }] : []),
      ...(home ? [{ command: `${home}/.local/bin/uv`, prependArgs: ["x"] }] : []),
    );
  }

  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.command}::${(candidate.prependArgs || []).join(" ")}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

const createTransportParams = (
  server: McpServerConfig,
  workspacePath: string,
): StdioServerParameters => {
  const normalized = normalizeCommandAndArgs(server.command, server.args);
  const env = {
    ...process.env,
    ...server.env,
  } as Record<string, string>;
  env.PATH = buildAugmentedPath();

  return {
    command: normalized.command,
    args: normalized.args,
    env,
    cwd: workspacePath,
    stderr: "pipe",
  };
};

const connectClient = async (
  server: McpServerConfig,
  workspacePath: string,
): Promise<{ client: Client; transport: StdioClientTransport }> => {
  const normalized = normalizeCommandAndArgs(server.command, server.args);
  const commandCandidates = getCommandCandidates(normalized.command);
  const attempted: string[] = [];
  let lastError: Error | null = null;

  for (const candidate of commandCandidates) {
    const candidateTokens = splitCommandString(candidate.command);
    const candidateCommand = candidateTokens[0] || candidate.command;
    const candidateInlineArgs = candidateTokens.slice(1);
    const client = new Client({ name: "iris-mcp", version: "1.0.0" });
    const transport = new StdioClientTransport({
      ...createTransportParams(server, workspacePath),
      command: candidateCommand,
      args: [
        ...candidateInlineArgs,
        ...(candidate.prependArgs || []),
        ...normalized.args,
      ],
    });

    attempted.push(
      `${candidateCommand}${
        candidateInlineArgs.length > 0 ? ` ${candidateInlineArgs.join(" ")}` : ""
      }${
        (candidate.prependArgs || []).length > 0
          ? ` ${(candidate.prependArgs || []).join(" ")}`
          : ""
      }`,
    );

    try {
      await client.connect(transport, { timeout: MCP_TIMEOUT_MS });
      return { client, transport };
    } catch (error) {
      await closeTransport(transport);
      lastError = error as Error;
      const message = lastError.message || "";
      const isEnoent = /ENOENT/i.test(message);

      if (!isEnoent) {
        throw lastError;
      }
    }
  }

  // Some desktop launch contexts have constrained PATH/environment.
  // If direct spawn failed with ENOENT, retry through a login shell.
  if (lastError && /ENOENT/i.test(lastError.message || "")) {
    const shellCommand = toShellCommand(normalized.command, normalized.args);
    const shellCandidates = ["/bin/zsh", "/bin/bash"];

    for (const shellPath of shellCandidates) {
      const client = new Client({ name: "iris-mcp", version: "1.0.0" });
      const transport = new StdioClientTransport({
        ...createTransportParams(server, workspacePath),
        command: shellPath,
        args: ["-lc", shellCommand],
      });

      attempted.push(`${shellPath} -lc ${shellCommand}`);

      try {
        await client.connect(transport, { timeout: MCP_TIMEOUT_MS });
        return { client, transport };
      } catch (error) {
        await closeTransport(transport);
        lastError = error as Error;
      }
    }
  }

  if (lastError) {
    const detail = attempted.length > 0 ? ` Tried: ${attempted.join(", ")}.` : "";
    throw new Error(`${lastError.message}${detail}`);
  }

  throw new Error("Failed to start MCP client transport");
};

const closeTransport = async (transport?: StdioClientTransport) => {
  if (!transport) return;
  try {
    await transport.close();
  } catch {
    // No-op; transport teardown should not fail request handling.
  }
};

export const listMcpServerTools = async (
  server: McpServerConfig,
  workspacePath: string,
): Promise<McpToolDefinition[]> => {
  let transport: StdioClientTransport | undefined;

  try {
    const { client, transport: activeTransport } = await connectClient(
      server,
      workspacePath,
    );
    transport = activeTransport;

    const listed = await client.listTools(undefined, { timeout: MCP_TIMEOUT_MS });
    return (listed.tools || []).map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: (tool.inputSchema || {}) as Record<string, unknown>,
    }));
  } finally {
    await closeTransport(transport);
  }
};

const callServerTool = async (
  server: McpServerConfig,
  workspacePath: string,
  toolName: string,
  input: Record<string, unknown>,
) => {
  let transport: StdioClientTransport | undefined;

  try {
    const { client, transport: activeTransport } = await connectClient(
      server,
      workspacePath,
    );
    transport = activeTransport;

    const result = await client.callTool(
      {
        name: toolName,
        arguments: input,
      },
      undefined,
      { timeout: MCP_TIMEOUT_MS },
    );

    return {
      success: !result.isError,
      server: server.name,
      tool: toolName,
      isError: !!result.isError,
      content: result.content,
      structuredContent: result.structuredContent,
    };
  } catch (error) {
    const err = error as Error;
    return {
      success: false,
      server: server.name,
      tool: toolName,
      isError: true,
      error: err.message,
    };
  } finally {
    await closeTransport(transport);
  }
};

export const buildMcpTools = async (
  servers: McpServerConfig[],
  workspacePath: string,
): Promise<Record<string, unknown>> => {
  const registered: Record<string, unknown> = {};

  for (const server of servers) {
    if (!server.enabled) continue;

    let tools: McpToolDefinition[] = [];

    try {
      tools = await listMcpServerTools(server, workspacePath);
    } catch (error) {
      const err = error as Error;
      console.warn(
        `[mcp] Failed to list tools for ${server.name} (${server.command}): ${err.message}`,
      );
      continue;
    }

    for (const tool of tools) {
      const key = `mcp_${safeToolToken(server.name)}_${safeToolToken(tool.name)}`;
      if (!key || registered[key]) continue;

      const schemaPreview = tool.inputSchema
        ? JSON.stringify(tool.inputSchema).slice(0, 800)
        : "{}";

      registered[key] = createTool({
        id: key,
        description:
          `MCP tool from server '${server.name}' (${server.command}) named '${tool.name}'. ` +
          `Pass the tool arguments directly as fields in the input object.` +
          `\n\nDeclared input schema:\n${schemaPreview}`,
        inputSchema: z.object({}).passthrough(),
        execute: async (params: Record<string, unknown>) =>
          callServerTool(server, workspacePath, tool.name, params || {}),
      });
    }
  }

  return registered;
};
