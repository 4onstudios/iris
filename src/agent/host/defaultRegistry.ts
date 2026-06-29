import { AgentRegistry } from "./AgentRegistry";
import type { AgentDescriptor, AgentRuntimeFactory } from "./AgentContract";

export const IRIS_DEFAULT_AGENT_DESCRIPTOR: AgentDescriptor = {
  id: "iris",
  name: "Iris",
  version: "1.0.0",
  source: "builtin",
  description: "Default built-in Iris coding agent runtime",
  capabilities: {
    tool_calling: true,
    streaming: true,
    approval_flow: true,
    workspace_search: true,
    filesystem: true,
    lsp: true,
    mcp: true,
  },
};

export const isTruthyEnv = (value: string | undefined): boolean => {
  if (!value) {
    return false;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
};

type ExternalShimRegistration<TRuntime> = {
  id?: string;
  name?: string;
  description?: string;
  runtimeFactory: AgentRuntimeFactory<TRuntime>;
};

type CreateDefaultAgentRegistryOptions<TRuntime> = {
  irisFactory: AgentRuntimeFactory<TRuntime>;
  externalShim?: ExternalShimRegistration<TRuntime>;
};

export const createDefaultAgentRegistry = <TRuntime>({
  irisFactory,
  externalShim,
}: CreateDefaultAgentRegistryOptions<TRuntime>): AgentRegistry<TRuntime> => {
  const registry = new AgentRegistry<TRuntime>();

  registry.registerBuiltin(IRIS_DEFAULT_AGENT_DESCRIPTOR, irisFactory, {
    asDefault: true,
  });

  if (externalShim) {
    const id = (externalShim.id || "external-agent").trim() || "external-agent";
    const name = (externalShim.name || "External Agent (Shim)").trim() || "External Agent (Shim)";

    registry.registerExternal(
      {
        id,
        name,
        version: "0.1.0",
        source: "external",
        description:
          externalShim.description ||
          "Feature-flagged external agent registration hook.",
        capabilities: {
          tool_calling: true,
          streaming: true,
          approval_flow: true,
          workspace_search: true,
          filesystem: true,
          lsp: true,
          mcp: true,
        },
        tags: ["feature-flag", "external", "shim"],
      },
      externalShim.runtimeFactory,
    );
  }

  return registry;
};
