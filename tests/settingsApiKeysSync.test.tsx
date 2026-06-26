/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";

jest.mock("../src/styles/Settings.css", () => ({}), { virtual: true });

jest.mock("../src/hooks/useSkillsPreferences", () => ({
  SKILLS_STORAGE_KEY: "settings.enabledSkills",
  useSkillsPreferences: () => ({
    skills: [],
    loading: false,
    toggleSkill: jest.fn(),
    enableAll: jest.fn(),
    disableAll: jest.fn(),
  }),
}));

jest.mock("../src/contexts/ThemeContext", () => ({
  useTheme: () => ({
    mode: "dark",
    setMode: jest.fn(),
  }),
}));

jest.mock("../src/library/tauri", () => ({
  isTauri: () => true,
  dialog: {},
}));

jest.mock("../src/library/agentApi", () => ({
  resolveApiUrl: (path: string) => path,
  agentHeaders: () => ({}),
  initDesktopConnection: jest.fn(async () => {}),
}));

jest.mock("../src/library/eventBus", () => ({
  eventBus: { emit: jest.fn() },
  Events: { CLEAR_ALL_TABS: "CLEAR_ALL_TABS", CLEAR_ALL_DIFFS: "CLEAR_ALL_DIFFS" },
}));

jest.mock("../src/library/localRuntime", () => ({
  checkLocalRuntimeConnection: jest.fn(async () => ({ ok: true, probeUrl: "http://127.0.0.1:11434/v1" })),
  DEFAULT_LOCAL_RUNTIME_API_KEY: "ollama",
  DEFAULT_LOCAL_RUNTIME_BASE_URL: "http://127.0.0.1:11434/v1",
  API_KEYS_STORAGE_KEY: "settings.apiKeys",
}));

jest.mock("../src/library/mcpSettings", () => ({
  MCP_SERVERS_STORAGE_KEY: "settings.mcpServers",
  loadMcpServersFromStorage: jest.fn(() => []),
  saveMcpServersToStorage: jest.fn(),
}));

jest.mock("../src/library/chatSessionStore", () => ({
  clearLocalChatSessionStorage: jest.fn(),
}));

jest.mock("../src/library/desktopWorkspace", () => ({
  clearDesktopWorkspacePath: jest.fn(),
  clearWindowState: jest.fn(),
  getWindowId: jest.fn(() => "test-window"),
}));

import Settings from "../src/components/Settings";

describe("Settings API key sync UX", () => {
  let container: HTMLDivElement;
  let backendAnthropicConfigured = false;

  const setupApiKeyState = (
    localAnthropicKey: string,
    initialBackendAnthropicConfigured: boolean,
  ) => {
    localStorage.setItem(
      "settings.apiKeys",
      JSON.stringify({
        ANTHROPIC_API_KEY: localAnthropicKey,
      }),
    );
    backendAnthropicConfigured = initialBackendAnthropicConfigured;
  };

  const flushPromises = async () => {
    await act(async () => {
      // Flush all pending microtasks. refreshBackendKeyStatus chains
      // multiple awaits (initDesktopConnection → syncApiKeysToBackend →
      // fetch GET), so a single Promise.resolve() is not enough.
      await new Promise<void>((resolve) => {
        // Use setImmediate-like batching via multiple microtask ticks.
        let remaining = 10;
        const tick = () => {
          if (remaining-- <= 0) {
            resolve();
            return;
          }
          Promise.resolve().then(tick);
        };
        tick();
      });
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);

    localStorage.clear();
    setupApiKeyState("sk-ant-test", false);

    global.fetch = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method || "GET").toUpperCase();

      if (method === "POST") {
        const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
        const postedAnthropicKey =
          parsedBody?.keys && typeof parsedBody.keys.ANTHROPIC_API_KEY === "string"
            ? parsedBody.keys.ANTHROPIC_API_KEY.trim()
            : "";
        backendAnthropicConfigured = postedAnthropicKey.length > 0;
        return {
          ok: true,
          json: async () => ({ success: true }),
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({
          success: true,
          keys: {
            OPENAI_API_KEY: false,
            ANTHROPIC_API_KEY: backendAnthropicConfigured,
            GOOGLE_GENERATIVE_AI_API_KEY: false,
            OPENROUTER_API_KEY: false,
            OPENROUTER_BASE_URL: false,
            OLLAMA_BASE_URL: false,
            OLLAMA_API_KEY: false,
            HF_TOKEN: false,
          },
        }),
      } as Response;
    }) as typeof fetch;
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.clearAllMocks();
  });

  it("shows unsynced state and allows inline Sync now", async () => {
    await act(async () => {
      ReactDOM.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          editorZoom={0}
          onUiZoomChange={jest.fn()}
          onEditorZoomChange={jest.fn()}
        />,
        container,
      );
    });

    await flushPromises();

    const apiKeysTab = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("API Keys"),
    ) as HTMLButtonElement;

    expect(apiKeysTab).not.toBeUndefined();

    await act(async () => {
      Simulate.click(apiKeysTab);
    });

    expect(container.textContent).toContain("Not synced");
    expect(container.textContent).toContain("Sync now");
    expect(container.textContent).toContain("1 unsynced key");
    expect(container.textContent).toContain("Sync 1 Unsynced Key");

    const syncNowButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Sync now"),
    ) as HTMLButtonElement;

    await act(async () => {
      Simulate.click(syncNowButton);
    });

    await flushPromises();

    await act(async () => {
      jest.advanceTimersByTime(2100);
    });

    const saveButtonAfterSync = container.querySelector(
      ".api-keys-save-btn",
    ) as HTMLButtonElement;

    expect(container.textContent).toContain("Active");
    expect(container.textContent).not.toContain("Not synced");
    expect(container.textContent).not.toContain("Sync 1 Unsynced Key");
    expect(saveButtonAfterSync.textContent).toContain("Save & Activate Keys");
  });

  it("does not show unsynced state when key is cleared locally", async () => {
    localStorage.clear();
    setupApiKeyState("", true);

    await act(async () => {
      ReactDOM.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          editorZoom={0}
          onUiZoomChange={jest.fn()}
          onEditorZoomChange={jest.fn()}
        />,
        container,
      );
    });

    await flushPromises();

    const apiKeysTab = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("API Keys"),
    ) as HTMLButtonElement;

    await act(async () => {
      Simulate.click(apiKeysTab);
    });

    expect(container.textContent).not.toContain("Not synced");
    expect(container.textContent).not.toContain("1 unsynced key");
    expect(container.textContent).toContain("Save & Activate Keys");
  });

  it("persists keys locally and reports local save when backend activation fails", async () => {
    localStorage.clear();
    setupApiKeyState("", false);

    global.fetch = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method || "GET").toUpperCase();

      if (method === "POST") {
        return {
          ok: false,
          status: 500,
          json: async () => ({ error: "backend offline" }),
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({
          success: true,
          keys: {
            OPENAI_API_KEY: false,
            ANTHROPIC_API_KEY: false,
            GOOGLE_GENERATIVE_AI_API_KEY: false,
            OPENROUTER_API_KEY: false,
            OPENROUTER_BASE_URL: false,
            OLLAMA_BASE_URL: false,
            OLLAMA_API_KEY: false,
            HF_TOKEN: false,
          },
        }),
      } as Response;
    }) as typeof fetch;

    await act(async () => {
      ReactDOM.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          editorZoom={0}
          onUiZoomChange={jest.fn()}
          onEditorZoomChange={jest.fn()}
        />,
        container,
      );
    });

    await flushPromises();

    const apiKeysTab = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("API Keys"),
    ) as HTMLButtonElement;

    await act(async () => {
      Simulate.click(apiKeysTab);
    });

    const anthropicInput = container.querySelector(
      'input[placeholder="sk-ant-..."]',
    ) as HTMLInputElement;

    await act(async () => {
      anthropicInput.value = "sk-ant-local-only";
      Simulate.change(anthropicInput);
    });

    const saveButton = container.querySelector(".api-keys-save-btn") as HTMLButtonElement;

    await act(async () => {
      Simulate.click(saveButton);
    });

    await flushPromises();

    const saved = JSON.parse(localStorage.getItem("settings.apiKeys") || "{}");
    expect(saved.ANTHROPIC_API_KEY).toBe("sk-ant-local-only");
    expect(container.textContent).toContain("Keys saved locally on this device, but backend activation failed");
    expect(container.textContent).toContain("backend offline");
  });
});
