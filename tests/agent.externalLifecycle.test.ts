import fs from "fs/promises";
import os from "os";
import path from "path";
import {
  ExternalAgentLifecycleManager,
} from "../src/agent/host/externalAgentLifecycle";

describe("ExternalAgentLifecycleManager", () => {
  let tempRoot: string;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-external-agent-"));
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it("loads manifest runtime module and creates registration", async () => {
    const modulePath = path.join(tempRoot, "external-runtime.cjs");
    const manifestPath = path.join(tempRoot, "external-agent.json");

    await fs.writeFile(
      modulePath,
      [
        "exports.createAgentRuntime = async function createAgentRuntime(context) {",
        "  return {",
        "    id: 'external-runtime',",
        "    modelId: context.modelId,",
        "    workspacePath: context.workspacePath,",
        "  };",
        "};",
      ].join("\n"),
      "utf8",
    );

    await fs.writeFile(
      manifestPath,
      JSON.stringify(
        {
          id: "custom",
          name: "Custom",
          version: "1.0.0",
          modulePath: "./external-runtime.cjs",
        },
        null,
        2,
      ),
      "utf8",
    );

    const lifecycle = new ExternalAgentLifecycleManager<Record<string, unknown>>(manifestPath);
    const registration = await lifecycle.createRegistration({
      modelId: "gpt-4o",
      workspacePath: "/tmp/workspace",
      mcpServers: [],
    });

    expect(registration.descriptor.id).toBe("custom");
    const runtime = await registration.runtimeFactory();
    expect(runtime).toEqual({
      id: "external-runtime",
      modelId: "gpt-4o",
      workspacePath: "/tmp/workspace",
    });
  });

  it("returns failed health when manifest module has no runtime export", async () => {
    const modulePath = path.join(tempRoot, "bad-runtime.cjs");
    const manifestPath = path.join(tempRoot, "bad-agent.json");

    await fs.writeFile(modulePath, "exports.notRuntime = true;\n", "utf8");
    await fs.writeFile(
      manifestPath,
      JSON.stringify(
        {
          id: "broken",
          name: "Broken",
          version: "1.0.0",
          modulePath: "./bad-runtime.cjs",
        },
        null,
        2,
      ),
      "utf8",
    );

    const lifecycle = new ExternalAgentLifecycleManager<Record<string, unknown>>(manifestPath);
    const health = await lifecycle.healthCheck();

    expect(health.ok).toBe(false);
    if (health.ok) {
      throw new Error("Expected health check failure");
    }

    if (!("reason" in health)) {
      throw new Error("Expected health check reason");
    }
    expect(health.reason).toContain("runtime factory export");
  });
});
