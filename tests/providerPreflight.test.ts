jest.mock("../src/library/tauri", () => ({
  isTauri: jest.fn(() => false),
}));

jest.mock("../src/library/localRuntime", () => ({
  isLocalModelId: jest.fn(() => true),
  getLocalRuntimeConfigFromStorage: jest.fn(),
  checkLocalRuntimeConnectionCached: jest.fn(),
}));

import { runModelProviderPreflight } from "../src/containers/chat/providerPreflight";
import { checkLocalRuntimeConnectionCached } from "../src/library/localRuntime";

describe("runModelProviderPreflight", () => {
  it("does not check the Iris model provider when the ACP agent manages its model", async () => {
    await expect(runModelProviderPreflight("ollama/unused", true)).resolves.toEqual({
      success: true,
    });
    expect(checkLocalRuntimeConnectionCached).not.toHaveBeenCalled();
  });
});
