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

const mockResolveApiUrl = jest.fn((path: string) => `http://127.0.0.1:8080${path}`);
const mockIsTauri = jest.fn(() => false);
const mockInvoke = jest.fn();
const mockTauriImport = jest.fn(async (_moduleName?: string) => ({ invoke: mockInvoke }));

jest.mock("../src/library/tauri", () => ({
  isTauri: () => mockIsTauri(),
}));

jest.mock("../src/library/tauriImport", () => ({
  tauriImport: (moduleName: string) => mockTauriImport(moduleName),
}));

jest.mock("../src/library/agentApi", () => ({
  initDesktopConnection: async () => undefined,
  agentHeaders: () => ({}),
  resolveApiUrl: (path: string) => mockResolveApiUrl(path),
}));

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({ getPropertyValue: () => "" }),
});

import { fetchGitDiffHunks, getGitDiffPollIntervalMs } from "../src/containers/CodeEditor";

describe("fetchGitDiffHunks", () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    mockResolveApiUrl.mockClear();
    mockIsTauri.mockReset();
    mockIsTauri.mockReturnValue(false);
    mockInvoke.mockReset();
    mockTauriImport.mockClear();
    (global as any).fetch = fetchMock;
  });

  it("calls git diff endpoint with no-store cache in web mode", async () => {
    const hunks = [{ id: "h1", linesAdded: 1, linesRemoved: 0 } as any];
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ hunks }),
    });

    const result = await fetchGitDiffHunks("/Users/me/iris/src/containers/CodeEditor.tsx");

    expect(mockResolveApiUrl).toHaveBeenCalledWith("/api/git/file-diff");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8080/api/git/file-diff?path=%2FUsers%2Fme%2Firis%2Fsrc%2Fcontainers%2FCodeEditor.tsx",
      {
        cache: "no-store",
      },
    );
    expect(mockTauriImport).not.toHaveBeenCalled();
    expect(result).toEqual(hunks);
  });

  it("returns empty array when hunks is not an array", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ hunks: null }),
    });

    const result = await fetchGitDiffHunks("/tmp/file.ts");
    expect(result).toEqual([]);
  });

  it("throws on non-ok response", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    });

    await expect(fetchGitDiffHunks("/tmp/file.ts")).rejects.toThrow("git diff request failed: 500");
  });

  it("uses Tauri invoke in desktop mode", async () => {
    const hunks = [{ id: "h2", linesAdded: 2, linesRemoved: 1 } as any];
    mockIsTauri.mockReturnValue(true);
    mockInvoke.mockResolvedValue({ hunks });

    const result = await fetchGitDiffHunks("/tmp/file.ts");

    expect(mockTauriImport).toHaveBeenCalledWith("@tauri-apps/api/tauri");
    expect(mockInvoke).toHaveBeenCalledWith("get_git_file_diff", { filePath: "/tmp/file.ts" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual(hunks);
  });
});

describe("getGitDiffPollIntervalMs", () => {
  it("returns base interval at level 0 and clamps invalid low levels", () => {
    expect(getGitDiffPollIntervalMs(0)).toBe(2000);
    expect(getGitDiffPollIntervalMs(-3)).toBe(2000);
  });

  it("doubles interval as backoff grows and caps at max", () => {
    expect(getGitDiffPollIntervalMs(1)).toBe(4000);
    expect(getGitDiffPollIntervalMs(2)).toBe(8000);
    expect(getGitDiffPollIntervalMs(3)).toBe(16000);
    expect(getGitDiffPollIntervalMs(4)).toBe(30000);
    expect(getGitDiffPollIntervalMs(99)).toBe(30000);
  });
});
