import {
  createDefaultAgentRegistry,
  IRIS_DEFAULT_AGENT_DESCRIPTOR,
} from "../src/agent/host/defaultRegistry";

describe("createDefaultAgentRegistry", () => {
  it("always registers iris as default agent", async () => {
    const registry = createDefaultAgentRegistry({
      irisFactory: async () => ({ runtime: "iris" }),
    });

    expect(registry.getDefaultAgentId()).toBe(IRIS_DEFAULT_AGENT_DESCRIPTOR.id);

    const runtime = await registry.createRuntime();
    expect(runtime).toEqual({ runtime: "iris" });
  });

  it("registers external agent and resolves preferred external id", async () => {
    const registry = createDefaultAgentRegistry({
      irisFactory: async () => ({ runtime: "iris" }),
      externalRegistration: {
        id: "custom",
        name: "Custom",
        runtimeFactory: async () => ({ runtime: "custom" }),
      },
    });

    const runtime = await registry.createRuntime("custom");
    expect(runtime).toEqual({ runtime: "custom" });
  });

  it("falls back to iris when preferred agent is unknown", async () => {
    const registry = createDefaultAgentRegistry({
      irisFactory: async () => ({ runtime: "iris" }),
      externalRegistration: {
        id: "custom",
        runtimeFactory: async () => ({ runtime: "custom" }),
      },
    });

    const runtime = await registry.createRuntime("missing");
    expect(runtime).toEqual({ runtime: "iris" });
  });
});
