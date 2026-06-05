/**
 * @jest-environment jsdom
 */

jest.mock("@monaco-editor/react", () => ({
  __esModule: true,
  default: () => null,
  useMonaco: () => null,
}));
jest.mock("monaco-editor", () => ({}));
jest.mock("../src/components/icons", () => ({
  CheckMark: "CheckMark",
}));
jest.mock("../src/library/editorTheme", () => ({
  EDITOR_THEMES: [],
  resolveEditorTheme: () => "iris-dark",
  getStoredEditorTheme: () => "iris-dark",
  normalizeEditorTheme: (t: string) => t,
}));
jest.mock("../src/contexts/ThemeContext", () => ({
  useTheme: () => ({ mode: "dark" }),
}));
jest.mock("../src/library/eventBus", () => ({
  eventBus: { subscribe: jest.fn(() => jest.fn()), emit: jest.fn() },
  Events: {},
}));
jest.mock("../src/components/Alert", () => () => null);
jest.mock("../src/containers/RateLimitMessage", () => () => null);

const mockInitDesktopConnection = jest.fn(async () => undefined);
const mockAgentHeaders: jest.Mock<Record<string, string>, []> = jest.fn(() => ({ "X-Desktop-Token": "test-token" }));
const mockResolveApiUrl = jest.fn((apiPath: string) => `http://127.0.0.1:8080${apiPath}`);

jest.mock("../src/library/agentApi", () => ({
  initDesktopConnection: () => mockInitDesktopConnection(),
  agentHeaders: () => mockAgentHeaders(),
  resolveApiUrl: (apiPath: string) => mockResolveApiUrl(apiPath),
}));

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({ getPropertyValue: () => "" }),
});

import { fetchGdScriptDiagnostics } from "../src/containers/CodeEditor";

describe("fetchGdScriptDiagnostics", () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    mockInitDesktopConnection.mockClear();
    mockAgentHeaders.mockClear();
    mockResolveApiUrl.mockClear();
    (global as any).fetch = fetchMock;
  });

  it("posts gdscript content to the lint endpoint", async () => {
    const diagnostics = [
      { line: 4, severity: "error", message: "Bad name", ruleId: "name-rule" },
    ];
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ available: true, diagnostics }),
    });

    const result = await fetchGdScriptDiagnostics(
      "/tmp/player.gd",
      "func _ready():\n\tpass\n",
    );

    expect(mockResolveApiUrl).toHaveBeenCalledWith("/api/gdscript/lint");
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:8080/api/gdscript/lint", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Desktop-Token": "test-token",
      },
      body: JSON.stringify({
        filePath: "/tmp/player.gd",
        code: "func _ready():\n\tpass\n",
      }),
      signal: undefined,
    });
    expect(result).toEqual(diagnostics);
  });

  it("returns empty diagnostics when gdlint is unavailable", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ available: false, diagnostics: [] }),
    });

    await expect(fetchGdScriptDiagnostics("/tmp/player.gd", "")).resolves.toEqual([]);
  });

  it("short-circuits when desktop token is unavailable", async () => {
    mockAgentHeaders.mockReturnValue({} as Record<string, string>);

    const result = await fetchGdScriptDiagnostics("/tmp/player.gd", "func _ready():\n\tpass\n");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });
});