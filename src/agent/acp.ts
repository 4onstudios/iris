import fs from "node:fs";
import { startAcpServer } from "@4onstudios/iris-agent";

import { createCodingAgent } from "./index";
import { parseAcpContextWindow } from "./acpAgentConfig";
import {
  assertAcpRuntimeIsConfigured,
  hydrateDesktopApiKeys,
} from "./acpRuntime";
import {
  sanitizeMcpServers,
  type McpServerConfig,
} from "../library/mcpSettings";
import {
  createDefaultAgentRegistry,
  ExternalAgentLifecycleManager,
} from "./host";

type AgentRuntime = Awaited<ReturnType<typeof createCodingAgent>>;

type IrisAcpOptions = {
  modelId?: string;
  contextWindow?: number;
  workspacePath?: string;
  mcpServers?: McpServerConfig[];
  preferredAgentId?: string;
};

const redirectConsoleToStderr = (): void => {
  const stderrLog = console.error.bind(console);
  console.log = stderrLog;
  console.debug = stderrLog;
  console.info = stderrLog;
  console.warn = stderrLog;
  console.dir = stderrLog;
  console.table = stderrLog;
  console.trace = stderrLog;
  console.group = stderrLog;
  console.groupCollapsed = stderrLog;
  console.groupEnd = stderrLog;
};

const createAgentRuntime = async (
  modelId: string,
  workspacePath: string,
  mcpServers: McpServerConfig[],
  preferredAgentId?: string,
  contextWindow?: number,
): Promise<AgentRuntime> => {
  const normalizedServers = sanitizeMcpServers(mcpServers);
  const normalizedPreferredAgentId = preferredAgentId?.trim() || "";
  let manifestExternalRegistration:
    | {
        id?: string;
        name?: string;
        description?: string;
        runtimeFactory: () => Promise<AgentRuntime>;
      }
    | undefined;

  const externalManifestPath =
    process.env.IRIS_ACP_EXTERNAL_AGENT_MANIFEST_PATH?.trim();
  if (externalManifestPath) {
    try {
      const lifecycle = new ExternalAgentLifecycleManager<AgentRuntime>(
        externalManifestPath,
      );
      const externalRegistration = await lifecycle.createRegistration({
        modelId,
        workspacePath,
        mcpServers: normalizedServers,
      });
      manifestExternalRegistration = {
        id: externalRegistration.descriptor.id,
        name: externalRegistration.descriptor.name,
        description:
          externalRegistration.descriptor.description ||
          "Manifest-based external agent runtime.",
        runtimeFactory: () =>
          Promise.resolve(externalRegistration.runtimeFactory()),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(
        "[acp] external manifest runtime unavailable, falling back to iris:",
        message,
      );
    }
  }

  const registry = createDefaultAgentRegistry<AgentRuntime>({
    irisFactory: () =>
      createCodingAgent(modelId, workspacePath, {
        mcpServers: normalizedServers,
        ...(contextWindow !== undefined ? {
          contextWindow,
          useMastraObservationalMemory: true,
          observationalMemorySettings: { model: modelId, scope: "thread" as const },
        } : {}),
      }),
    externalRegistration: manifestExternalRegistration,
  });

  return registry.createRuntime(normalizedPreferredAgentId || undefined, {
    requiredCapabilities: ["tool_calling", "streaming"],
    requiredPermissions: ["workspace_read"],
  });
};

const tryParseMcpJson = (
  rawJson?: string,
  sourceLabel = "env",
): McpServerConfig[] | null => {
  if (!rawJson || !rawJson.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(rawJson.trim());
    if (Array.isArray(parsed)) {
      return sanitizeMcpServers(parsed);
    }
  } catch (error) {
    console.warn(
      `[acp] Failed to parse MCP servers JSON from ${sourceLabel}:`,
      error instanceof Error ? error.message : String(error),
    );
  }
  return null;
};

const tryReadMcpFile = (
  filePath?: string,
  sourceLabel = "file",
): McpServerConfig[] | null => {
  if (!filePath || !filePath.trim()) {
    return null;
  }
  try {
    const content = fs.readFileSync(filePath.trim(), "utf8");
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) {
      return sanitizeMcpServers(parsed);
    }
  } catch (error) {
    console.warn(
      `[acp] Failed to read MCP servers from ${sourceLabel}:`,
      error instanceof Error ? error.message : String(error),
    );
  }
  return null;
};

const resolveMcpServers = (
  optionsMcpServers?: McpServerConfig[],
  cliMcpServersRaw?: string,
  cliMcpServersFileRaw?: string,
): McpServerConfig[] => {
  if (optionsMcpServers !== undefined) {
    return optionsMcpServers;
  }

  if (cliMcpServersRaw) {
    const cliParsed = tryParseMcpJson(cliMcpServersRaw, "CLI args");
    if (cliParsed !== null) {
      return cliParsed;
    }
  }

  if (cliMcpServersFileRaw) {
    const cliFileParsed = tryReadMcpFile(cliMcpServersFileRaw, "CLI file");
    if (cliFileParsed !== null) {
      return cliFileParsed;
    }
  }

  const irisEnvParsed = tryParseMcpJson(
    process.env.IRIS_MCP_SERVERS,
    "IRIS_MCP_SERVERS env",
  );
  if (irisEnvParsed !== null) {
    return irisEnvParsed;
  }

  const airisEnvParsed = tryParseMcpJson(
    process.env.AIRIS_MCP_SERVERS,
    "AIRIS_MCP_SERVERS env",
  );
  if (airisEnvParsed !== null) {
    return airisEnvParsed;
  }

  const irisFileParsed = tryReadMcpFile(
    process.env.IRIS_MCP_SERVERS_FILE,
    "IRIS_MCP_SERVERS_FILE env",
  );
  if (irisFileParsed !== null) {
    return irisFileParsed;
  }

  const airisFileParsed = tryReadMcpFile(
    process.env.AIRIS_MCP_SERVERS_FILE,
    "AIRIS_MCP_SERVERS_FILE env",
  );
  if (airisFileParsed !== null) {
    return airisFileParsed;
  }

  return [];
};

export const runIrisAcpAgent = async (
  options: IrisAcpOptions = {},
): Promise<void> => {
  redirectConsoleToStderr();

  const modelId = options.modelId || process.env.IRIS_ACP_MODEL_ID || "gpt-4o";
  const workspacePath =
    options.workspacePath || process.env.IRIS_ACP_WORKSPACE || process.cwd();
  const preferredAgentId =
    options.preferredAgentId ||
    process.env.IRIS_ACP_PREFERRED_AGENT_ID ||
    "";

  const mcpServers = resolveMcpServers(options.mcpServers);
  const contextWindow = parseAcpContextWindow(options.contextWindow);

  await hydrateDesktopApiKeys();
  assertAcpRuntimeIsConfigured(modelId);

  if (contextWindow !== undefined) {
    await startAcpServer(
      (requestedModelId, targetWorkspace) => createAgentRuntime(
        requestedModelId || modelId,
        targetWorkspace || workspacePath,
        mcpServers,
        preferredAgentId,
        contextWindow,
      ),
      workspacePath,
      modelId,
      { contextWindowTokens: contextWindow, useMastraObservationalMemory: true },
    );
    return;
  }

  const runtime = await createAgentRuntime(
    modelId,
    workspacePath,
    mcpServers,
    preferredAgentId,
  );
  await startAcpServer(runtime, workspacePath);
};

const parseArgValue = (argv: string[], name: string): string | undefined => {
  const prefix = `--${name}=`;
  const direct = argv.find((arg) => arg.startsWith(prefix));
  if (direct) {
    return direct.slice(prefix.length);
  }

  const index = argv.indexOf(`--${name}`);
  if (index >= 0 && index + 1 < argv.length) {
    return argv[index + 1];
  }

  return undefined;
};

export const main = async (): Promise<void> => {
  redirectConsoleToStderr();

  const argv = process.argv.slice(2);
  const mcpServersArg = parseArgValue(argv, "mcp-servers");
  const mcpServersFileArg = parseArgValue(argv, "mcp-servers-file");

  const modelId =
    parseArgValue(argv, "modelId") || parseArgValue(argv, "model");
  const workspacePath = parseArgValue(argv, "workspace");
  const contextWindowArg = parseArgValue(argv, "context-window");
  const contextWindow = parseAcpContextWindow(
    contextWindowArg ?? (argv.includes("--context-window") ? "" : undefined),
  );
  const preferredAgentId = parseArgValue(argv, "agent");

  const resolvedWorkspace =
    workspacePath || process.env.IRIS_ACP_WORKSPACE || process.cwd();
  const resolvedModelId =
    modelId || process.env.IRIS_ACP_MODEL_ID || "gpt-4o";

  console.error("🚀 Iris Agent CLI");
  console.error(`📁 Workspace: ${resolvedWorkspace}`);
  console.error(`🤖 Model: ${resolvedModelId}`);
  console.error("🔗 Starting ACP server over stdio...");

  const hasCliMcpServers =
    mcpServersArg !== undefined || mcpServersFileArg !== undefined;
  const mcpServers = hasCliMcpServers
    ? resolveMcpServers(undefined, mcpServersArg, mcpServersFileArg)
    : undefined;

  await runIrisAcpAgent({
    modelId: resolvedModelId,
    contextWindow,
    workspacePath: resolvedWorkspace,
    preferredAgentId,
    mcpServers,
  });
};

const isDirectExecution = (): boolean => {
  const entryPath = process.argv[1]?.replace(/\\/g, "/").trim();
  if (!entryPath) {
    return false;
  }

  return (
    entryPath.endsWith("/src/agent/acp.ts") ||
    entryPath.endsWith("/src/agent/acp.js") ||
    entryPath.endsWith("/dist/acp.js") ||
    entryPath.endsWith("/dist/cli.js") ||
    entryPath.endsWith("/cli.js")
  );
};

if (isDirectExecution()) {
  main().catch((error: unknown) => {
    console.error("ACP agent failed:", error);
    process.exitCode = 1;
  });
}
