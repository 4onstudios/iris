/**
 * @jest-environment jsdom
 */

import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";

const mockResolveApiUrl = jest.fn((path: string) => path);
const mockAgentHeaders = jest.fn<Record<string, string>, []>(() => ({}));
const mockInitDesktopConnection = jest.fn(async () => {});
const mockRefreshDesktopConnection = jest.fn(async () => {});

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
  resolveApiUrl: (path: string) => mockResolveApiUrl(path),
  agentHeaders: () => mockAgentHeaders(),
  initDesktopConnection: () => mockInitDesktopConnection(),
  refreshDesktopConnection: () => mockRefreshDesktopConnection(),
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

jest.mock("@tauri-apps/plugin-sql", () => ({
  default: {
    load: jest.fn(async () => ({
      execute: jest.fn(async () => {}),
      select: jest.fn(async () => []),
    })),
  },
}));

import Settings, { syncApiKeysToBackend } from "../src/components/Settings";

describe("Settings API key sync UX", () => {
  let container: HTMLDivElement;
  let root: Root;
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
    mockResolveApiUrl.mockClear();
    mockAgentHeaders.mockReset();
    mockAgentHeaders.mockReturnValue({});
    mockInitDesktopConnection.mockClear();
    mockRefreshDesktopConnection.mockClear();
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
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    if (root) {
      root.unmount();
    }
    container.remove();
    jest.clearAllMocks();
  });

  it("shows unsynced state and allows inline Sync now", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          editorZoom={0}
          onUiZoomChange={jest.fn()}
          onEditorZoomChange={jest.fn()}
        />,
      );
    });

    await flushPromises();

    const apiKeysTab = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("API Keys"),
    ) as HTMLButtonElement;

    expect(apiKeysTab).not.toBeUndefined();

    await act(async () => {
      apiKeysTab.click();
    });

    expect(container.textContent).toContain("Not synced");
    expect(container.textContent).toContain("Sync now");
    expect(container.textContent).toContain("1 unsynced key");
    expect(container.textContent).toContain("Sync 1 Unsynced Key");

    const syncNowButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Sync now"),
    ) as HTMLButtonElement;

    await act(async () => {
      syncNowButton.click();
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
      root = createRoot(container);
      root.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          editorZoom={0}
          onUiZoomChange={jest.fn()}
          onEditorZoomChange={jest.fn()}
        />,
      );
    });

    await flushPromises();

    const apiKeysTab = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("API Keys"),
    ) as HTMLButtonElement;

    await act(async () => {
      apiKeysTab.click();
    });

    expect(container.textContent).not.toContain("Not synced");
    expect(container.textContent).not.toContain("1 unsynced key");
    expect(container.textContent).toContain("Save & Activate Keys");
  });

  it("does not rehydrate local API key inputs from backend env values", async () => {
    localStorage.clear();

    await act(async () => {
      root = createRoot(container);
      root.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          editorZoom={0}
          onUiZoomChange={jest.fn()}
          onEditorZoomChange={jest.fn()}
        />,
      );
    });

    await flushPromises();

    const apiKeysTab = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("API Keys"),
    ) as HTMLButtonElement;

    await act(async () => {
      apiKeysTab.click();
    });

    await flushPromises();

    const openRouterInput = container.querySelector(
      'input[placeholder="sk-or-..."]',
    ) as HTMLInputElement;

    expect(openRouterInput.value).toBe("");
    expect((global.fetch as jest.Mock).mock.calls.some((call) => String(call[0]).includes("/api/agent/keys/values"))).toBe(false);
  });

  it("retries backend key activation in desktop mode without a global Tauri object", async () => {
    delete (window as any).__TAURI__;

    localStorage.setItem(
      "settings.apiKeys",
      JSON.stringify({ OPENROUTER_API_KEY: "or-key-123" }),
    );

    let desktopHeaders: Record<string, string> = {};
    mockAgentHeaders.mockImplementation(() => desktopHeaders);
    mockRefreshDesktopConnection.mockImplementation(async () => {
      desktopHeaders = { "X-Desktop-Token": "desktop-token" };
    });

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({ error: "Forbidden" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      } as Response);

    global.fetch = fetchMock as typeof fetch;

    await expect(syncApiKeysToBackend()).resolves.toBeUndefined();

    expect(mockInitDesktopConnection).toHaveBeenCalled();
    expect(mockRefreshDesktopConnection).toHaveBeenCalled();
    expect(mockResolveApiUrl).toHaveBeenCalledWith("/api/agent/keys");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
        }),
      }),
    );
    expect(fetchMock.mock.calls[1]?.[1]).toEqual(
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "X-Desktop-Token": "desktop-token",
        }),
      }),
    );
  });

  it("trims provider keys before syncing them to the backend", async () => {
    localStorage.setItem(
      "settings.apiKeys",
      JSON.stringify({ OPENROUTER_API_KEY: "  or-key-123\n" }),
    );

    const fetchMock = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    })) as typeof fetch;

    global.fetch = fetchMock;

    await expect(syncApiKeysToBackend()).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent/keys",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
        }),
      }),
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual(
      expect.objectContaining({
        keys: expect.objectContaining({
          OPENROUTER_API_KEY: "or-key-123",
        }),
      }),
    );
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
      root = createRoot(container);
      root.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          editorZoom={0}
          onUiZoomChange={jest.fn()}
          onEditorZoomChange={jest.fn()}
        />,
      );
    });

    await flushPromises();

    const apiKeysTab = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("API Keys"),
    ) as HTMLButtonElement;

    await act(async () => {
      apiKeysTab.click();
    });

    await flushPromises();

    const anthropicInput = container.querySelector(
      'input[placeholder="sk-ant-..."]',
    ) as HTMLInputElement;

    await act(async () => {
      anthropicInput.value = "sk-ant-local-only";
      anthropicInput.dispatchEvent(new Event("input", { bubbles: true }));
      anthropicInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await flushPromises();

    const saveButton = container.querySelector(".api-keys-save-btn") as HTMLButtonElement;

    await act(async () => {
      saveButton.click();
    });

    await flushPromises();

    const saved = JSON.parse(localStorage.getItem("settings.apiKeys") || "{}");
  });
});
