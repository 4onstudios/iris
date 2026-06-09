/**
 * @jest-environment jsdom
 *
 * Verifies that GitDiffEditor passes the old (pre-change) content to the
 * Monaco DiffEditor `original` prop (left/red side) and the new (post-change)
 * content to the `modified` prop (right/green side).
 *
 * The regression this guards against: old and new content were swapped so
 * the entire new file appeared as deleted on the left and the right showed
 * nothing, instead of only the changed lines being highlighted green.
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

// ── CSS modules ──────────────────────────────────────────────────────────────
jest.mock("../src/styles/App.css", () => ({}), { virtual: true });

// ── Monaco ───────────────────────────────────────────────────────────────────
const mockDiffEditorSpy = jest.fn();

jest.mock("@monaco-editor/react", () => ({
  __esModule: true,
  DiffEditor: (props: unknown) => {
    mockDiffEditorSpy(props);
    return null;
  },
  useMonaco: () => null,
}));

// ── Theme / settings stubs ────────────────────────────────────────────────────
jest.mock("../src/contexts/ThemeContext", () => ({
  __esModule: true,
  useTheme: () => ({ mode: "dark" }),
}));

jest.mock("../src/library/editorTheme", () => ({
  __esModule: true,
  EDITOR_THEMES: { iris: "iris" },
  getStoredEditorTheme: () => "iris",
  normalizeEditorTheme: (v: string) => v,
  resolveEditorTheme: (_id: string, _mode: string) => "iris",
}));

jest.mock("../src/library/theme", () => ({
  __esModule: true,
  getTheme: () => ({
    bg: { primary: "#1e1e1e", secondary: "#252526", tertiary: "#2d2d2d" },
    text: { primary: "#d4d4d4" },
    syntax: {
      function: "#dcdcaa",
      keyword: "#569cd6",
      variable: "#9cdcfe",
      property: "#9cdcfe",
      string: "#ce9178",
      number: "#b5cea8",
    },
    border: "#3c3c3c",
  }),
  normalizeThemeMode: (m: string) => m,
  THEME_MODES: { dark: "dark", light: "light" },
}));

jest.mock("../src/library/monacoColors", () => ({
  __esModule: true,
  toMonacoColor: (c: string) => c,
}));

import GitDiffEditor from "../src/components/GitDiffEditor";

// ─────────────────────────────────────────────────────────────────────────────

describe("GitDiffEditor side assignment", () => {
  let container: HTMLDivElement;

  // OLD file: 6 lines
  const OLD = [
    "# Thermite",                              // line 1
    "",                                        // line 2
    "A lightweight Redis-backed task scheduler.", // line 3
    "",                                        // line 4 (blank)
    "## Features",                             // line 5
    "Built for speed.",                        // line 6
  ].join("\n");

  // NEW file: 7 lines — line 4 inserted ("Supports retries…")
  // Monaco will highlight line 4 green (addition)
  const NEW = [
    "# Thermite",                              // line 1 (unchanged)
    "",                                        // line 2 (unchanged)
    "A lightweight Redis-backed task scheduler.", // line 3 (unchanged)
    "Supports retries and exponential backoff.", // line 4 ← NEW (green)
    "",                                        // line 5
    "## Features",                             // line 6
    "Built for speed.",                        // line 7
  ].join("\n");

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    mockDiffEditorSpy.mockClear();
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
  });

  it("puts oldCode on the original (left) side and newCode on the modified (right) side", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, { oldCode: OLD, newCode: NEW, filePath: "README.md" }),
        container,
      );
    });

    expect(mockDiffEditorSpy).toHaveBeenCalledTimes(1);
    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;

    // Left side = original = the OLD content (before change)
    expect(props.original).toBe(OLD);

    // Right side = modified = the NEW content (after change)
    expect(props.modified).toBe(NEW);
  });

  it("regression: new content must NOT appear on the original (left/red) side", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, { oldCode: OLD, newCode: NEW, filePath: "README.md" }),
        container,
      );
    });

    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;

    // If old/new are swapped the entire new file lands on the left side
    expect(props.original).not.toBe(NEW);
    expect(props.modified).not.toBe(OLD);
  });

  it("regression: line 4 addition appears only on modified (right/green) side", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, { oldCode: OLD, newCode: NEW, filePath: "README.md" }),
        container,
      );
    });

    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;
    const addedLine = "Supports retries and exponential backoff.";

    // The added paragraph must be in the modified (new) side only
    expect(props.modified as string).toContain(addedLine);
    // It must NOT be in the original (old) side
    expect(props.original as string).not.toContain(addedLine);
  });
});
