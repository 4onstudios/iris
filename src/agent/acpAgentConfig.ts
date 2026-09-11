export type AgentConfig = {
  id: string;
  name: string;
  command: string;
  args: (workspace: string, options?: { modelId?: string }) => string[];
};

export type AgentDescriptor = Pick<AgentConfig, "id" | "name" | "command">;

export const agents: AgentConfig[] = [
  {
    id: "iris",
    name: "Iris",
    command: "iris-agent",
    args: (workspace, options) => {
      const commandArgs = [
        "--workspace",
        workspace,
        "--acp",
      ];
      if (options?.modelId && options.modelId.trim()) {
        commandArgs.push("--modelId", options.modelId.trim());
      }
      return commandArgs;
    },
  },
  {
    id: "other-agent",
    name: "Other Agent",
    command: "other-agent",
    args: (workspace, options) => {
      const commandArgs = [
        "--workspace",
        workspace,
        "--acp",
      ];
      if (options?.modelId && options.modelId.trim()) {
        commandArgs.push("--modelId", options.modelId.trim());
      }
      return commandArgs;
    },
  },
];

export const DEFAULT_ACP_AGENT_ID = "iris";

export const listAcpAgentDescriptors = (): AgentDescriptor[] =>
  agents.map(({ id, name, command }) => ({ id, name, command }));

export const getAcpAgentConfig = (agentId: string): AgentConfig | null => {
  const normalizedId = agentId.trim();
  return agents.find((agent) => agent.id === normalizedId) || null;
};
