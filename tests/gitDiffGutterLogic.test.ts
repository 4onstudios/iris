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
  Spinner: "Spinner",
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

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({
    getPropertyValue: () => "",
  }),
});

import {
  getGitGutterChangeKind,
  isGitDiffTrackableFile,
} from "../src/containers/CodeEditor";

describe("isGitDiffTrackableFile", () => {
  it("returns true for a normal source file", () => {
    expect(isGitDiffTrackableFile({ path: "/repo/src/app.ts", type: "code" })).toBe(true);
  });

  it("returns false for missing path", () => {
    expect(isGitDiffTrackableFile(undefined)).toBe(false);
    expect(isGitDiffTrackableFile({ path: "" } as any)).toBe(false);
  });

  it("returns false for diff/blob pseudo paths", () => {
    expect(isGitDiffTrackableFile({ path: "diff://foo.ts" } as any)).toBe(false);
    expect(isGitDiffTrackableFile({ path: "release://v1.2.3.md" } as any)).toBe(false);
    expect(isGitDiffTrackableFile({ path: "blob:abc123" } as any)).toBe(false);
  });

  it("returns false for media file types", () => {
    expect(isGitDiffTrackableFile({ path: "/repo/a.png", type: "image" } as any)).toBe(false);
    expect(isGitDiffTrackableFile({ path: "/repo/a.mp4", type: "video" } as any)).toBe(false);
    expect(isGitDiffTrackableFile({ path: "/repo/a.mp3", type: "audio" } as any)).toBe(false);
    expect(isGitDiffTrackableFile({ path: "/repo/a.pdf", type: "pdf" } as any)).toBe(false);
  });

  it("returns false when file is a diff tab", () => {
    expect(isGitDiffTrackableFile({ path: "/repo/src/app.ts", isDiff: true } as any)).toBe(false);
  });

  it("returns false when explicit diff tracking skip flag is set", () => {
    expect(
      isGitDiffTrackableFile({
        path: "/repo/src/app.ts",
        type: "code",
        skipGitDiffTracking: true,
      } as any),
    ).toBe(false);
  });
});

describe("getGitGutterChangeKind", () => {
  it("classifies deleted hunks", () => {
    expect(getGitGutterChangeKind({ linesAdded: 0, linesRemoved: 3 } as any)).toBe("deleted");
  });

  it("classifies modified hunks", () => {
    expect(getGitGutterChangeKind({ linesAdded: 2, linesRemoved: 1 } as any)).toBe("modified");
  });

  it("classifies added hunks", () => {
    expect(getGitGutterChangeKind({ linesAdded: 4, linesRemoved: 0 } as any)).toBe("added");
  });
});
