export type AgentConfig = {
  id: string;
  name: string;
  command: string;
  modelSelection: "client" | "agent";
  args: (workspace: string, options?: { modelId?: string; contextWindow?: number }) => string[];
};

export type AgentDescriptor = Pick<AgentConfig, "id" | "name" | "command">;

export const agents: AgentConfig[] = [
  {
    id: "iris",
    name: "Iris",
    command: "iris-agent",
    modelSelection: "client",
    args: (workspace, options) => {
      const commandArgs = [
        "--workspace",
        workspace,
        "--acp",
      ];
      if (options?.modelId && options.modelId.trim()) {
        commandArgs.push("--modelId", options.modelId.trim());
      }
      if (options?.contextWindow !== undefined) {
        commandArgs.push("--context-window", String(parseAcpContextWindow(options.contextWindow)));
      }
      return commandArgs;
    },
  },
  {
    id: "codex",
    name: "Codex",
    command: "codex-acp",
    modelSelection: "agent",
    args: () => [],
  },
];

export const DEFAULT_ACP_AGENT_ID = "iris";

export const listAcpAgentDescriptors = (): AgentDescriptor[] =>
  agents.map(({ id, name, command }) => ({ id, name, command }));

export const getAcpAgentConfig = (agentId: string): AgentConfig | null => {
  const normalizedId = agentId.trim();
  return agents.find((agent) => agent.id === normalizedId) || null;
};

export const agentManagesModel = (agentId: string): boolean =>
  getAcpAgentConfig(agentId)?.modelSelection === "agent";

export const parseAcpContextWindow = (value: unknown): number | undefined => {
  if (value === undefined) return undefined;
  const match = typeof value === "string" || typeof value === "number"
    ? /^(\d+(?:\.\d+)?)\s*([kKmM]?)$/.exec(String(value).trim().replaceAll(",", ""))
    : null;
  const tokens = match
    ? Number(match[1]) * (match[2].toLowerCase() === "m" ? 1_000_000 : match[2].toLowerCase() === "k" ? 1_000 : 1)
    : NaN;
  if (!Number.isSafeInteger(tokens) || tokens < 8_000) {
    throw new Error("Invalid context window. Use at least 8K tokens, such as 100000, 100K, or 1M.");
  }
  if (tokens > 1_000_000) {
    console.warn(`ACP context window ${tokens} exceeds iris-agent's 1M maximum; using 1000000 tokens.`);
    return 1_000_000;
  }
  return tokens;
};
