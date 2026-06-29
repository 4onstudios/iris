import { AgentRegistry } from "../src/agent/host/AgentRegistry";
import type { AgentDescriptor, AgentRuntime } from "../src/agent/host/AgentContract";

const createDescriptor = (
  id: string,
  source: "builtin" | "external" = "builtin",
): AgentDescriptor => ({
  id,
  name: id,
  version: "1.0.0",
  source,
});

const createRuntime = (descriptor: AgentDescriptor): AgentRuntime => ({
  descriptor,
  startSession: async (context) => ({
    sessionId: context.sessionId,
    agentId: descriptor.id,
    createdAt: Date.now(),
  }),
  runTurn: async () => ({ text: "ok" }),
  endSession: async () => {},
});

describe("AgentRegistry", () => {
  it("registers builtin agents and resolves default", async () => {
    const registry = new AgentRegistry();
    const iris = createDescriptor("iris", "builtin");
    const backup = createDescriptor("backup", "builtin");

    registry.registerBuiltin(iris, () => createRuntime(iris), { asDefault: true });
    registry.registerBuiltin(backup, () => createRuntime(backup));

    expect(registry.getDefaultAgentId()).toBe("iris");
    expect(registry.resolveAgentId()).toBe("iris");

    const runtime = await registry.createRuntime();
    expect(runtime.descriptor.id).toBe("iris");
  });

  it("falls back to default when preferred agent is missing", () => {
    const registry = new AgentRegistry();
    const iris = createDescriptor("iris", "builtin");

    registry.registerBuiltin(iris, () => createRuntime(iris), { asDefault: true });

    expect(registry.resolveAgentId("missing-agent")).toBe("iris");
  });

  it("prevents duplicate registration", () => {
    const registry = new AgentRegistry();
    const iris = createDescriptor("iris", "builtin");

    registry.registerBuiltin(iris, () => createRuntime(iris), { asDefault: true });

    expect(() => {
      registry.registerBuiltin(iris, () => createRuntime(iris));
    }).toThrow("already registered");
  });

  it("rejects source mismatch in registration path", () => {
    const registry = new AgentRegistry();
    const external = createDescriptor("external-agent", "external");

    expect(() => {
      registry.registerBuiltin(external, () => createRuntime(external));
    }).toThrow("must be 'builtin'");
  });

  it("registers external agent and allows selecting it", async () => {
    const registry = new AgentRegistry();
    const iris = createDescriptor("iris", "builtin");
    const external = createDescriptor("custom", "external");

    registry.registerBuiltin(iris, () => createRuntime(iris), { asDefault: true });
    registry.registerExternal(external, () => createRuntime(external));

    const runtime = await registry.createRuntime("custom");
    expect(runtime.descriptor.id).toBe("custom");
  });

  it("falls back to default when preferred agent violates policy", async () => {
    const registry = new AgentRegistry();
    const iris: AgentDescriptor = {
      ...createDescriptor("iris", "builtin"),
      capabilities: {
        tool_calling: true,
        streaming: true,
      },
      permissions: {
        workspace_read: "allow",
      },
    };
    const limitedExternal: AgentDescriptor = {
      ...createDescriptor("limited", "external"),
      capabilities: {
        tool_calling: false,
        streaming: false,
      },
      permissions: {
        workspace_read: "deny",
      },
    };

    registry.registerBuiltin(iris, () => createRuntime(iris), { asDefault: true });
    registry.registerExternal(limitedExternal, () => createRuntime(limitedExternal));

    const runtime = await registry.createRuntime("limited", {
      requiredCapabilities: ["tool_calling", "streaming"],
      requiredPermissions: ["workspace_read"],
    });

    expect(runtime.descriptor.id).toBe("iris");
  });
});
