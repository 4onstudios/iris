jest.mock("../src/library/tauri", () => ({
  isTauri: jest.fn(),
}));

jest.mock("../src/library/agentApi", () => ({
  initDesktopConnection: jest.fn(),
  refreshDesktopConnection: jest.fn(),
  agentHeaders: jest.fn(() => ({ "X-Desktop-Token": "test-token" })),
  resolveApiUrl: jest.fn((path: string) => path),
}));

jest.mock("../src/library/localRuntime", () => ({
  isLocalModelId: jest.fn(() => true),
  getLocalRuntimeConfigFromStorage: jest.fn(),
  checkLocalRuntimeConnectionCached: jest.fn(),
}));

import { runModelProviderPreflight } from "../src/containers/chat/providerPreflight";
import { checkLocalRuntimeConnectionCached, getLocalRuntimeConfigFromStorage } from "../src/library/localRuntime";
import { isTauri } from "../src/library/tauri";
import { initDesktopConnection, refreshDesktopConnection } from "../src/library/agentApi";

describe("runModelProviderPreflight", () => {
  beforeEach(() => {
    (isTauri as jest.Mock).mockReturnValue(false);
    (initDesktopConnection as jest.Mock).mockResolvedValue(undefined);
    (refreshDesktopConnection as jest.Mock).mockResolvedValue(undefined);
    (getLocalRuntimeConfigFromStorage as jest.Mock).mockReturnValue({ baseUrl: "http://localhost", apiKey: "test" });
    jest.clearAllMocks();
    (globalThis as typeof globalThis & { fetch: jest.Mock }).fetch = jest.fn();
  });

  it("does not check the Iris model provider when the ACP agent manages its model", async () => {
    await expect(runModelProviderPreflight("ollama/unused", true)).resolves.toEqual({
      success: true,
    });
    expect(checkLocalRuntimeConnectionCached).not.toHaveBeenCalled();
  });

  it("skips the desktop connection and key sync for agent-managed models", async () => {
    (isTauri as jest.Mock).mockReturnValue(true);
    (initDesktopConnection as jest.Mock).mockRejectedValue(new Error("sidecar unavailable"));

    await expect(runModelProviderPreflight("ollama/unused", true)).resolves.toEqual({
      success: true,
    });
    expect(initDesktopConnection).not.toHaveBeenCalled();
    expect(checkLocalRuntimeConnectionCached).not.toHaveBeenCalled();
  });

  it("skips local runtime and credential checks when AHP is configured", async () => {
    (isTauri as jest.Mock).mockReturnValue(true);
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, source: "settings", config: { url: "wss://host.example/ahp" } }),
    });

    await expect(runModelProviderPreflight("ollama/model")).resolves.toEqual({ success: true });
    expect(initDesktopConnection).toHaveBeenCalled();
    expect(globalThis.fetch).toHaveBeenCalledWith("/api/agent/ahp-connection", expect.objectContaining({
      headers: { "X-Desktop-Token": "test-token" },
      cache: "no-store",
    }));
    expect(checkLocalRuntimeConnectionCached).not.toHaveBeenCalled();
  });

  it("checks whether an environment-managed AHP connection is active", async () => {
    (isTauri as jest.Mock).mockReturnValue(true);
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, source: "environment", config: { url: "wss://host.example/ahp" } }),
    });

    await expect(runModelProviderPreflight("openrouter/model")).resolves.toEqual({ success: true });
    expect(checkLocalRuntimeConnectionCached).not.toHaveBeenCalled();
  });

  it("continues normal local provider checks when no AHP connection is selected", async () => {
    (isTauri as jest.Mock).mockReturnValue(true);
    (globalThis.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, source: "default", config: null }),
    });
    (checkLocalRuntimeConnectionCached as jest.Mock).mockResolvedValue({ ok: false, probeUrl: "http://localhost", message: "offline" });

    await expect(runModelProviderPreflight("ollama/model")).resolves.toMatchObject({ success: false });
    expect(checkLocalRuntimeConnectionCached).toHaveBeenCalled();
  });

  it("fails preflight when the authenticated AHP status cannot be read", async () => {
    (isTauri as jest.Mock).mockReturnValue(true);
    (globalThis.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 403 });

    await expect(runModelProviderPreflight("ollama/model")).resolves.toEqual({
      success: false,
      error: "Failed to check the AHP connection (HTTP 403).",
    });
    expect(checkLocalRuntimeConnectionCached).not.toHaveBeenCalled();
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    expect(refreshDesktopConnection).toHaveBeenCalledTimes(2);
  });

  it("refreshes the desktop connection and retries a stale AHP status token", async () => {
    (isTauri as jest.Mock).mockReturnValue(true);
    (globalThis.fetch as jest.Mock)
      .mockResolvedValueOnce({ ok: false, status: 403 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, source: "environment", config: { url: "wss://host.example/ahp" } }),
      });

    await expect(runModelProviderPreflight("openrouter/model")).resolves.toEqual({ success: true });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(refreshDesktopConnection).toHaveBeenCalledTimes(1);
    expect(checkLocalRuntimeConnectionCached).not.toHaveBeenCalled();
  });

  it("refreshes after a transient desktop service failure before using ACP checks", async () => {
    (isTauri as jest.Mock).mockReturnValue(true);
    (globalThis.fetch as jest.Mock)
      .mockRejectedValueOnce(new Error("connection refused"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, source: "default", config: null }),
      });
    (checkLocalRuntimeConnectionCached as jest.Mock).mockResolvedValue({ ok: false, probeUrl: "http://localhost", message: "offline" });

    await expect(runModelProviderPreflight("ollama/model")).resolves.toMatchObject({ success: false });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(refreshDesktopConnection).toHaveBeenCalledTimes(1);
    expect(checkLocalRuntimeConnectionCached).toHaveBeenCalled();
  });
});
