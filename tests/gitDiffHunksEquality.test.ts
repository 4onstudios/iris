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

const cssVars: Record<string, string> = {
  "--search-highlight-duration": "2000",
  "--app-code-font-size-base": "11",
};

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({
    getPropertyValue: (name: string) => cssVars[name] || "",
  }),
});

import { areGitDiffHunksEqual } from "../src/containers/CodeEditor";

describe("areGitDiffHunksEqual", () => {
  it("returns true for equivalent hunks", () => {
    const left = [
      {
        id: "h1",
        newStart: 10,
        newLines: 2,
        oldStart: 10,
        oldLines: 2,
        modifiedRangeStart: 10,
        modifiedRangeLines: 2,
      },
    ] as any;

    const right = [
      {
        id: "h1",
        newStart: 10,
        newLines: 2,
        oldStart: 10,
        oldLines: 2,
        modifiedRangeStart: 10,
        modifiedRangeLines: 2,
      },
    ] as any;

    expect(areGitDiffHunksEqual(left, right)).toBe(true);
  });

  it("returns false when line ranges differ", () => {
    const left = [
      {
        id: "h1",
        newStart: 10,
        newLines: 2,
        oldStart: 10,
        oldLines: 2,
        modifiedRangeStart: 10,
        modifiedRangeLines: 2,
      },
    ] as any;

    const right = [
      {
        id: "h1",
        newStart: 11,
        newLines: 2,
        oldStart: 10,
        oldLines: 2,
        modifiedRangeStart: 10,
        modifiedRangeLines: 2,
      },
    ] as any;

    expect(areGitDiffHunksEqual(left, right)).toBe(false);
  });
});
