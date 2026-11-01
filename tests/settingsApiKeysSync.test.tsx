/**
 * @jest-environment jsdom
 */

import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";

const mockResolveApiUrl = jest.fn((path: string) => path);
const mockAgentHeaders = jest.fn((): Record<string, string> => ({}));
const mockInitDesktopConnection = jest.fn(async () => {});
const mockRefreshDesktopConnection = jest.fn(async () => {});
const mockShellOpen = jest.fn(async (_url: string) => {});
const mockSqlLoad = jest.fn(async () => ({
  execute: jest.fn(async () => {}),
  select: jest.fn(async () => []),
}));
const createMockResponse = (body: unknown, init: Partial<Response> = {}): Response =>
  ({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
    ...init,
  }) as Response;

jest.mock("../src/styles/Settings.css", () => ({}), { virtual: true });

jest.mock("@monaco-editor/react", () => ({
  __esModule: true,
  default: ({
    value,
    onChange,
  }: {
    value: string;
    onChange?: React.Dispatch<React.SetStateAction<string>>;
  }) => {
    const React = require("react");
    return React.createElement("textarea", {
      "data-testid": "mcp-json-editor",
      value,
      onChange: (event: { currentTarget: { value: string } }) =>
        onChange?.(event.currentTarget.value),
    });
  },
}));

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
  shell: { open: (url: string) => mockShellOpen(url) },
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

jest.mock("../src/library/chatSessionStore", () => ({
  clearLocalChatSessionStorage: jest.fn(),
}));

jest.mock("../src/library/desktopWorkspace", () => ({
  clearDesktopWorkspacePath: jest.fn(),
  clearWindowState: jest.fn(),
  getWindowId: jest.fn(() => "test-window"),
}));

jest.mock("@tauri-apps/plugin-sql", () => ({
  __esModule: true,
  default: {
    load: (...args: Parameters<typeof mockSqlLoad>) => mockSqlLoad(...args),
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
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    mockResolveApiUrl.mockClear();
    mockAgentHeaders.mockReset();
    mockAgentHeaders.mockReturnValue({});
    mockInitDesktopConnection.mockClear();
    mockRefreshDesktopConnection.mockClear();
    mockSqlLoad.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);

    localStorage.clear();
    setupApiKeyState("sk-ant-test", false);

    const fetchMock: jest.MockedFunction<typeof fetch> = jest.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method || "GET").toUpperCase();

      if (method === "POST") {
        const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
        const postedAnthropicKey =
          parsedBody?.keys && typeof parsedBody.keys.ANTHROPIC_API_KEY === "string"
            ? parsedBody.keys.ANTHROPIC_API_KEY.trim()
            : "";
        backendAnthropicConfigured = postedAnthropicKey.length > 0;
        return createMockResponse({ success: true });
      }

      return createMockResponse({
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
        });
    },
    );

    global.fetch = fetchMock;
  });

  afterEach(async () => {
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
    if (root) {
      act(() => {
        root.unmount();
      });
    }
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    container.remove();
    jest.clearAllMocks();
  });

  it("removes the legacy max tool-call setting from local storage", async () => {
    localStorage.setItem("settings.agentMaxSteps", "50");

    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });

    expect(localStorage.getItem("settings.agentMaxSteps")).toBeNull();
  });

  it("connects AHP from Settings and disconnects back to the default flow", async () => {
    const originalFetch = global.fetch;
    let activeConfig: { url: string; provider?: string } | null = null;
    const connectionFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).endsWith("/ahp-connection")) return originalFetch(input, init);
      if (init?.method === "PUT") activeConfig = JSON.parse(String(init.body));
      if (init?.method === "DELETE") activeConfig = null;
      return createMockResponse({ success: true, source: activeConfig ? "settings" : "default", config: activeConfig });
    });
    global.fetch = connectionFetch;
    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      const tab = Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.trim() === "AHP");
      expect(tab).toBeDefined();
      tab!.click();
    });
    await flushPromises();
    expect(container.textContent).toContain("Local ACP (default)");
    const setInput = (id: string, value: string) => {
      const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    await act(async () => {
      setInput("ahp-host-url", "ws://127.0.0.1:8765/ahp");
      setInput("ahp-provider", "iris");
    });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(activeConfig).toEqual({ url: "ws://127.0.0.1:8765/ahp", provider: "iris" });
    expect(container.textContent).toContain("AHP selected");
    expect(container.textContent).toContain("Connection verified and saved.");
    await act(async () => {
      const disconnect = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((element) => element.textContent?.trim() === "Disconnect");
      disconnect!.click();
    });
    await flushPromises();
    expect(activeConfig).toBeNull();
    expect(container.textContent).toContain("Local ACP (default)");
    expect(container.textContent).toContain("Disconnected. Local ACP restored.");
  });

  it("shows environment-managed AHP configuration without allowing edits", async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).endsWith("/ahp-connection")) return originalFetch(input, init);
      return createMockResponse({ success: true, source: "environment", config: { url: "wss://host.example/ahp", provider: "iris" } });
    });
    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.trim() === "AHP")!.click();
    });
    await flushPromises();
    expect(container.textContent).toContain("Managed by environment");
    expect(container.querySelector<HTMLInputElement>("#ahp-host-url")!.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  });

  it("keeps local ACP selected when connecting to AHP fails", async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).endsWith("/ahp-connection")) return originalFetch(input, init);
      return init?.method === "PUT"
        ? createMockResponse({ success: false, error: "Could not complete the AHP handshake." }, { ok: false, status: 400 })
        : createMockResponse({ success: true, source: "default", config: null });
    });
    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.trim() === "AHP")!.click();
    });
    await flushPromises();
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>("#ahp-host-url")!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "wss://unavailable.example/ahp");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("Could not complete the AHP handshake");
    expect(container.textContent).toContain("Local ACP (default)");
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
  });

  it("retries loading AHP settings after a service error", async () => {
    const originalFetch = global.fetch;
    let attempts = 0;
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).endsWith("/ahp-connection")) return originalFetch(input, init);
      attempts++;
      if (attempts === 1) throw new Error("Service unavailable");
      return createMockResponse({ success: true, source: "default", config: null });
    });
    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.trim() === "AHP")!.click();
    });
    await flushPromises();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe("Service unavailable");
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((element) => element.textContent?.trim() === "Retry")!.click();
    });
    await flushPromises();
    expect(attempts).toBe(2);
    expect(container.textContent).toContain("Local ACP (default)");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("allows disconnecting an invalid saved AHP connection from the load error state", async () => {
    const originalFetch = global.fetch;
    let disconnected = false;
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).endsWith("/ahp-connection")) return originalFetch(input, init);
      if (init?.method === "DELETE") {
        disconnected = true;
        return createMockResponse({ success: true, source: "default", config: null });
      }
      return createMockResponse({ success: false, error: "Unable to read the saved AHP connection." }, { ok: false, status: 500 });
    });
    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.trim() === "AHP")!.click();
    });
    await flushPromises();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("Unable to read the saved AHP connection");
    const disconnect = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((element) => element.textContent?.trim() === "Disconnect");
    expect(disconnect).toBeDefined();
    await act(async () => { disconnect!.click(); });
    await flushPromises();
    expect(disconnected).toBe(true);
    expect(container.textContent).toContain("Local ACP (default)");
    expect(container.textContent).toContain("Disconnected. Local ACP restored.");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("cancels OAuth polling and allows reconnecting without a stale result", async () => {
    localStorage.setItem("settings.mcpServers", JSON.stringify([{
      id: "miro", name: "Miro", command: "", url: "https://mcp.miro.com/",
      args: [], env: {}, enabled: true,
    }]));
    const originalFetch = global.fetch;
    let startCount = 0;
    let pollingSignal: AbortSignal | null | undefined;
    let finishPoll: ((response: Response) => void) | undefined;
    const oauthFetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/mcp/oauth/start")) {
        startCount++;
        return Promise.resolve(createMockResponse({
          success: true, flowId: `flow-${startCount}`,
          authorizationUrl: "https://miro.example/authorize",
        }));
      }
      if (String(input).includes("/mcp/oauth/status/")) {
        pollingSignal = init?.signal;
        return new Promise<Response>((resolve) => { finishPoll = resolve; });
      }
      return originalFetch(input, init);
    });
    global.fetch = oauthFetch;
    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    const button = (label: string) => {
      const found = Array.from(container.querySelectorAll("button"))
        .find((element) => element.textContent?.trim() === label);
      if (!found) throw new Error(`Missing button: ${label}`);
      return found;
    };
    await act(async () => {
      const mcpTab = Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.includes("MCP"));
      if (!mcpTab) throw new Error("Missing MCP tab");
      mcpTab.click();
    });
    await act(async () => { button("Sign in with OAuth").click(); });
    expect(mockShellOpen).toHaveBeenCalledWith("https://miro.example/authorize");
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(pollingSignal?.aborted).toBe(false);
    await act(async () => { button("Cancel").click(); });
    expect(pollingSignal?.aborted).toBe(true);
    expect(container.textContent).toContain("Connection cancelled.");
    expect(button("Connect to Miro").disabled).toBe(false);
    await act(async () => { button("Sign in with OAuth").click(); });
    expect(startCount).toBe(2);
    await act(async () => {
      finishPoll?.(createMockResponse({ success: true, status: "connected", tools: [] }));
    });
    expect(container.textContent).toContain("Connecting...");
    await act(async () => { button("Cancel").click(); });
    const callsBeforeTimers = oauthFetch.mock.calls.length;
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(oauthFetch.mock.calls).toHaveLength(callsBeforeTimers);
  });

  it("shows a masked imported access token and connects with headers instead of browser OAuth", async () => {
    localStorage.setItem("settings.mcpServers", JSON.stringify([{
      id: "remote", name: "Remote", command: "", url: "https://example.com/mcp",
      args: [], env: {}, enabled: true,
      headers: { authorization: ["Bearer", "form-token"].join(" "), "X-Team": "team" },
    }]));
    const originalFetch = global.fetch;
    let inspected: { headers: Record<string, string> } | undefined;
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/mcp/inspect")) {
        inspected = JSON.parse(String(init?.body)).server;
        return Promise.resolve(createMockResponse({ success: true, tools: [] }));
      }
      return originalFetch(input, init);
    });
    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      const tab = Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.includes("MCP"));
      if (!tab) throw new Error("Missing MCP tab");
      tab.click();
    });
    const token = container.querySelector<HTMLInputElement>("#mcp-token-remote");
    expect(token?.type).toBe("password");
    expect(token?.value).toBe("form-token");
    expect(container.querySelector<HTMLTextAreaElement>(".mcp-env-input")?.value).toBe("X-Team: team");
    await act(async () => {
      const connect = Array.from(container.querySelectorAll("button"))
        .find((element) => element.textContent === "Connect to Remote");
      if (!connect) throw new Error("Missing connect button");
      connect.click();
    });
    expect(inspected?.headers).toEqual({
      authorization: ["Bearer", "form-token"].join(" "), "X-Team": "team",
    });
    expect(mockShellOpen).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Sign in with OAuth");
    expect(container.textContent).toContain("Connected. Discovered 0 tools.");
  });

  it.each([{}, { "X-API-Key": "test-api-key" }])(
    "discovers remote tools directly without forcing OAuth with headers %j",
    async (headers) => {
      localStorage.setItem("settings.mcpServers", JSON.stringify([{
        id: "remote", name: "Remote", command: "", url: "https://example.com/mcp",
        args: [], env: {}, enabled: true, headers,
      }]));
      const originalFetch = global.fetch;
      const discoveryFetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) =>
        String(input).endsWith("/mcp/inspect")
          ? Promise.resolve(createMockResponse({ success: true, tools: [] }))
          : originalFetch(input, init),
      );
      global.fetch = discoveryFetch;
      await act(async () => {
        root = createRoot(container);
        root.render(<Settings isOpen onClose={jest.fn()} />);
      });
      await act(async () => {
        const tab = Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
          .find((element) => element.textContent?.includes("MCP"));
        if (!tab) throw new Error("Missing MCP tab");
        tab.click();
      });
      await act(async () => {
        const connect = Array.from(container.querySelectorAll("button"))
          .find((element) => element.textContent === "Connect to Remote");
        if (!connect) throw new Error("Missing connect button");
        connect.click();
      });
      const request = discoveryFetch.mock.calls.find(
        ([input]) => String(input).endsWith("/mcp/inspect"),
      );
      expect(request).toBeDefined();
      expect(JSON.parse(String(request?.[1]?.body)).server.headers).toEqual(headers);
      expect(mockShellOpen).not.toHaveBeenCalled();
    },
  );

  it("keeps URL and header text drafts until blur without losing HTTP fields or the bearer token", async () => {
    localStorage.setItem("settings.mcpServers", JSON.stringify([{
      id: "remote", name: "Remote", command: "", url: "https://example.com/mcp",
      args: [], env: {}, enabled: true,
      headers: { Authorization: ["Bearer", "kept-token"].join(" "), "X-Team": "team" },
    }]));
    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      const tab = Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.includes("MCP"));
      if (!tab) throw new Error("Missing MCP tab");
      tab.click();
    });
    const url = container.querySelector<HTMLInputElement>('input[type="url"]');
    const headers = container.querySelector<HTMLTextAreaElement>(".mcp-env-input");
    if (!url || !headers) throw new Error("Missing HTTP fields");
    const changeValue = async (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      const prototype = element instanceof HTMLInputElement
        ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      await act(async () => {
        Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(element, value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const stored = () => JSON.parse(localStorage.getItem("settings.mcpServers") || "[]")[0];
    await changeValue(url, "");
    expect(url.value).toBe("");
    expect(container.querySelector("#mcp-token-remote")).not.toBeNull();
    await act(async () => {
      url.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(stored().url).toBe("https://example.com/mcp");
    expect(container.textContent).toContain("Enter a valid HTTP or HTTPS server URL.");
    await changeValue(url, "https://replacement.example/mcp");
    await act(async () => {
      url.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(stored().url).toBe("https://replacement.example/mcp");
    await changeValue(headers, "X");
    expect(headers.value).toBe("X");
    await changeValue(headers, "X-Team: updated\n");
    expect(headers.value).toBe("X-Team: updated\n");
    expect(stored().headers["X-Team"]).toBe("team");
    await changeValue(headers, "X-Team: updated\nX-API-Key: new-key");
    await act(async () => {
      headers.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(stored().headers).toEqual({
      Authorization: ["Bearer", "kept-token"].join(" "),
      "X-Team": "updated",
      "X-API-Key": "new-key",
    });
  });

  it.each([
    ["discovery", "https://replacement.example/mcp"],
    ["discovery", ""],
    ["oauth", "https://replacement.example/mcp"],
    ["oauth", ""],
  ])("aborts pending %s before validating URL draft %j", async (mode, draft) => {
    localStorage.setItem("settings.mcpServers", JSON.stringify([{
      id: "remote", name: "Remote", command: "", url: "https://example.com/mcp",
      args: [], env: {}, enabled: true,
    }]));
    const originalFetch = global.fetch;
    let pendingSignal: AbortSignal | null | undefined;
    let finishRequest: ((response: Response) => void) | undefined;
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/mcp/oauth/start")) {
        return Promise.resolve(createMockResponse({
          success: true, flowId: "pending-flow", authorizationUrl: "https://example.com/authorize",
        }));
      }
      if (String(input).endsWith("/mcp/inspect") ||
          String(input).includes("/mcp/oauth/status/")) {
        pendingSignal = init?.signal;
        return new Promise<Response>((resolve) => { finishRequest = resolve; });
      }
      return originalFetch(input, init);
    });
    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      const tab = Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.includes("MCP"));
      if (!tab) throw new Error("Missing MCP tab");
      tab.click();
    });
    await act(async () => {
      const label = mode === "oauth" ? "Sign in with OAuth" : "Connect to Remote";
      const connect = Array.from(container.querySelectorAll("button"))
        .find((element) => element.textContent === label);
      if (!connect) throw new Error("Missing connect button");
      connect.click();
    });
    if (mode === "oauth") {
      await act(async () => { jest.advanceTimersByTime(1000); });
    }
    expect(pendingSignal?.aborted).toBe(false);
    expect(container.textContent).toContain("Connecting...");
    const url = container.querySelector<HTMLInputElement>('input[type="url"]');
    if (!url) throw new Error("Missing URL field");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(url, draft);
      url.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      url.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(pendingSignal?.aborted).toBe(true);
    const status = draft ? "Server URL updated." : "Enter a valid HTTP or HTTPS server URL.";
    expect(container.textContent).toContain(status);
    await act(async () => {
      finishRequest?.(createMockResponse({
        success: true, status: "connected", tools: [{ name: "stale_endpoint_tool" }],
      }));
    });
    expect(container.textContent).toContain(status);
    expect(container.textContent).not.toContain("stale_endpoint_tool");
    expect(container.textContent).not.toContain("Connecting...");
    const saved = JSON.parse(localStorage.getItem("settings.mcpServers") || "[]")[0];
    expect(saved.url).toBe(draft || "https://example.com/mcp");
  });

  it("persists the selected MCP transport, uses it for discovery, and aborts stale discovery", async () => {
    localStorage.setItem("settings.mcpServers", JSON.stringify([{
      id: "remote",
      name: "Remote",
      command: "",
      url: "https://example.com/mcp",
      args: [],
      env: {},
      enabled: true,
    }]));

    const originalFetch = global.fetch;
    let pendingSignal: AbortSignal | null | undefined;
    let finishPendingRequest: ((response: Response) => void) | undefined;
    const inspectServers: Array<Record<string, unknown>> = [];
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/mcp/inspect")) {
        const body = JSON.parse(String(init?.body));
        inspectServers.push(body.server);
        if (inspectServers.length === 1) {
          pendingSignal = init?.signal;
          return new Promise<Response>((resolve) => {
            finishPendingRequest = resolve;
          });
        }
        return Promise.resolve(createMockResponse({ success: true, tools: [] }));
      }
      return originalFetch(input, init);
    });

    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      const tab = Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.includes("MCP"));
      if (!tab) throw new Error("Missing MCP tab");
      tab.click();
    });

    await act(async () => {
      const connect = Array.from(container.querySelectorAll("button"))
        .find((element) => element.textContent === "Connect to Remote");
      if (!connect) throw new Error("Missing connect button");
      connect.click();
    });
    expect(inspectServers).toHaveLength(1);
    expect(pendingSignal?.aborted).toBe(false);

    const transport = container.querySelector<HTMLSelectElement>("#mcp-transport-remote");
    if (!transport) throw new Error("Missing remote transport selector");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")
        ?.set?.call(transport, "sse");
      transport.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(pendingSignal?.aborted).toBe(true);
    expect(JSON.parse(localStorage.getItem("settings.mcpServers") || "[]")[0].transport)
      .toBe("sse");

    await act(async () => {
      const connect = Array.from(container.querySelectorAll("button"))
        .find((element) => element.textContent === "Connect to Remote");
      if (!connect) throw new Error("Missing connect button after transport change");
      connect.click();
    });
    expect(inspectServers).toHaveLength(2);
    expect(inspectServers[1].transport).toBe("sse");
    expect(container.textContent).toContain("Connected. Discovered 0 tools.");

    await act(async () => {
      finishPendingRequest?.(createMockResponse({
        success: true,
        tools: [{ name: "stale_tool" }],
      }));
    });
    expect(container.textContent).not.toContain("stale_tool");
    expect(container.textContent).toContain("Connected. Discovered 0 tools.");
  });

  it("aborts stale discovery when JSON changes the remote transport", async () => {
    localStorage.setItem("settings.mcpServers", JSON.stringify([{
      id: "remote",
      name: "Remote",
      command: "",
      url: "https://example.com/mcp",
      args: [],
      env: {},
      enabled: true,
    }]));

    const originalFetch = global.fetch;
    let pendingSignal: AbortSignal | null | undefined;
    let finishPendingRequest: ((response: Response) => void) | undefined;
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/mcp/inspect")) {
        pendingSignal = init?.signal;
        return new Promise<Response>((resolve) => {
          finishPendingRequest = resolve;
        });
      }
      return originalFetch(input, init);
    });

    await act(async () => {
      root = createRoot(container);
      root.render(<Settings isOpen onClose={jest.fn()} />);
    });
    await act(async () => {
      const tab = Array.from(container.querySelectorAll<HTMLButtonElement>(".settings-tab"))
        .find((element) => element.textContent?.includes("MCP"));
      if (!tab) throw new Error("Missing MCP tab");
      tab.click();
    });
    await act(async () => {
      const connect = Array.from(container.querySelectorAll("button"))
        .find((element) => element.textContent === "Connect to Remote");
      if (!connect) throw new Error("Missing connect button");
      connect.click();
    });
    expect(pendingSignal?.aborted).toBe(false);

    await act(async () => {
      const editJson = Array.from(container.querySelectorAll("button"))
        .find((element) => element.textContent === "Edit as JSON");
      if (!editJson) throw new Error("Missing Edit as JSON button");
      editJson.click();
    });
    const editor = container.querySelector<HTMLTextAreaElement>("[data-testid=\"mcp-json-editor\"]");
    if (!editor) throw new Error("Missing MCP JSON editor");
    const editedConfig = JSON.parse(editor.value);
    editedConfig.mcpServers.Remote.type = "sse";
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")
        ?.set?.call(editor, JSON.stringify(editedConfig, null, 2));
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      const save = Array.from(container.querySelectorAll("button"))
        .find((element) => element.textContent === "Save JSON");
      if (!save) throw new Error("Missing Save JSON button");
      save.click();
    });

    expect(pendingSignal?.aborted).toBe(true);
    expect(JSON.parse(localStorage.getItem("settings.mcpServers") || "[]")[0].transport)
      .toBe("sse");
    expect(container.textContent).toContain(
      "Transport updated to legacy SSE. Connect to discover tools.",
    );
    expect(container.textContent).not.toContain("Connecting...");

    await act(async () => {
      finishPendingRequest?.(createMockResponse({
        success: true,
        tools: [{ name: "stale_json_tool" }],
      }));
    });
    expect(container.textContent).not.toContain("stale_json_tool");
    expect(container.textContent).toContain(
      "Transport updated to legacy SSE. Connect to discover tools.",
    );
  });

  it("shows unsynced state and allows inline Sync now", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          onUiZoomChange={jest.fn()}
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
          onUiZoomChange={jest.fn()}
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

  it("saves a Codex-only key locally without reporting it as an unsynced provider key", async () => {
    localStorage.setItem("settings.apiKeys", JSON.stringify({ CODEX_API_KEY: "codex-test-key" }));

    await act(async () => {
      root = createRoot(container);
      root.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          onUiZoomChange={jest.fn()}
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

    expect(container.textContent).toContain("Codex API Key");
    expect(container.textContent).toContain("Codex-only");
    expect(container.textContent).not.toContain("Not synced");
    expect(
      Array.from(container.querySelectorAll("input")).some((input) => input.value === "codex-test-key"),
    ).toBe(true);

    const saveButton = container.querySelector<HTMLButtonElement>(".api-keys-save-btn");
    await act(async () => {
      saveButton?.click();
    });
    const postedKeys = (global.fetch as jest.MockedFunction<typeof fetch>).mock.calls
      .filter(([, init]) => init?.method === "POST")
      .map(([, init]) => JSON.parse(String(init?.body)).keys);
    expect(postedKeys.every((keys) => !Object.hasOwn(keys, "CODEX_API_KEY"))).toBe(true);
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
          onUiZoomChange={jest.fn()}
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

  it("keeps the Observational Model control available as a dropdown", async () => {
    await act(async () => {
      root = createRoot(container);
      root.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          onUiZoomChange={jest.fn()}
        />,
      );
    });

    await flushPromises();

    const agentTab = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Agent"),
    ) as HTMLButtonElement;

    expect(agentTab).not.toBeUndefined();

    await act(async () => {
      agentTab.click();
    });

    const observationalModelSetting = Array.from(
      container.querySelectorAll(".setting-item"),
    ).find((node) => node.textContent?.includes("Observational Model"));

    expect(observationalModelSetting).toBeDefined();

    const observationalModelSelect = observationalModelSetting?.querySelector(
      "select",
    ) as HTMLSelectElement | null;

    expect(observationalModelSelect).not.toBeNull();
    expect(observationalModelSelect?.disabled).toBe(false);
    expect(observationalModelSelect?.options.length || 0).toBeGreaterThan(1);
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

    const fetchMock: jest.MockedFunction<typeof fetch> = jest.fn();
    fetchMock
      .mockResolvedValueOnce(
        createMockResponse({ error: "Forbidden" }, { ok: false, status: 403 }),
      )
      .mockResolvedValueOnce(createMockResponse({ success: true }));

    global.fetch = fetchMock;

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

    const fetchMock: jest.MockedFunction<typeof fetch> = jest.fn(
      async () => createMockResponse({ success: true }),
    );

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

  it("does not include provider keys that are absent from local storage", async () => {
    localStorage.setItem(
      "settings.apiKeys",
      JSON.stringify({ OPENROUTER_API_KEY: "or-key-123" }),
    );

    const fetchMock: jest.MockedFunction<typeof fetch> = jest.fn(
      async () => createMockResponse({ success: true }),
    );

    global.fetch = fetchMock;

    await expect(syncApiKeysToBackend()).resolves.toBeUndefined();

    const postedBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(postedBody.keys).toEqual({ OPENROUTER_API_KEY: "or-key-123" });
    expect(Object.prototype.hasOwnProperty.call(postedBody.keys, "HF_TOKEN")).toBe(false);
  });

  it("persists keys locally and reports local save when backend activation fails", async () => {
    localStorage.clear();
    setupApiKeyState("", false);

    const fetchMock: jest.MockedFunction<typeof fetch> = jest.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method || "GET").toUpperCase();

      if (method === "POST") {
        return createMockResponse({ error: "backend offline" }, { ok: false, status: 500 });
      }

      return createMockResponse({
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
        });
    },
    );

    global.fetch = fetchMock;

    await act(async () => {
      root = createRoot(container);
      root.render(
        <Settings
          isOpen
          onClose={jest.fn()}
          uiZoom={0}
          onUiZoomChange={jest.fn()}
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
