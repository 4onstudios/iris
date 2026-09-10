import { startAcpServer } from "@4onstudios/iris-agent";

import { createCodingAgent } from "./index";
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
      }),
    externalRegistration: manifestExternalRegistration,
  });

  return registry.createRuntime(normalizedPreferredAgentId || undefined, {
    requiredCapabilities: ["tool_calling", "streaming"],
    requiredPermissions: ["workspace_read"],
  });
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

  await hydrateDesktopApiKeys();
  assertAcpRuntimeIsConfigured(modelId);

  const runtime = await createAgentRuntime(
    modelId,
    workspacePath,
    options.mcpServers || [],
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

const main = async (): Promise<void> => {
  const argv = process.argv.slice(2);
  await runIrisAcpAgent({
    modelId: parseArgValue(argv, "model"),
    workspacePath: parseArgValue(argv, "workspace"),
    preferredAgentId: parseArgValue(argv, "agent"),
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
    entryPath.endsWith("/dist/acp.js")
  );
};

if (isDirectExecution()) {
  main().catch((error: unknown) => {
    console.error("ACP agent failed:", error);
    process.exitCode = 1;
  });
}
