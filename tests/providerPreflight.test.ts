jest.mock("../src/library/tauri", () => ({
  isTauri: jest.fn(),
}));

jest.mock("../src/library/agentApi", () => ({
  initDesktopConnection: jest.fn(),
  agentHeaders: jest.fn(),
  resolveApiUrl: jest.fn(),
}));

jest.mock("../src/library/localRuntime", () => ({
  isLocalModelId: jest.fn(() => true),
  getLocalRuntimeConfigFromStorage: jest.fn(),
  checkLocalRuntimeConnectionCached: jest.fn(),
}));

import { runModelProviderPreflight } from "../src/containers/chat/providerPreflight";
import { checkLocalRuntimeConnectionCached } from "../src/library/localRuntime";
import { isTauri } from "../src/library/tauri";
import { initDesktopConnection } from "../src/library/agentApi";

describe("runModelProviderPreflight", () => {
  beforeEach(() => {
    (isTauri as jest.Mock).mockReturnValue(false);
    jest.clearAllMocks();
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
});
