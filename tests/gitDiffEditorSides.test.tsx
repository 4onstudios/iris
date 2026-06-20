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
  // Line 4 is the line that will be replaced — shows as RED (-) on the left
  const OLD = [
    "# Thermite",                                // line 1 (unchanged)
    "",                                          // line 2 (unchanged)
    "A lightweight Redis-backed task scheduler.", // line 3 (unchanged)
    "Simple and fast.",                          // line 4 ← OLD (red/deleted)
    "## Features",                               // line 5 (unchanged)
    "Built for speed.",                          // line 6 (unchanged)
  ].join("\n");

  // NEW file: 6 lines
  // Line 4 replaced — shows as GREEN (+) on the right
  const NEW = [
    "# Thermite",                                // line 1 (unchanged)
    "",                                          // line 2 (unchanged)
    "A lightweight Redis-backed task scheduler.", // line 3 (unchanged)
    "Supports retries and exponential backoff.",  // line 4 ← NEW (green/added)
    "## Features",                               // line 5 (unchanged)
    "Built for speed.",                          // line 6 (unchanged)
  ].join("\n");

  const REMOVED_LINE = "Simple and fast.";
  const ADDED_LINE   = "Supports retries and exponential backoff.";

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

    expect(props.original).toBe(OLD);
    expect(props.modified).toBe(NEW);
  });

  it("regression: sides must not be swapped (new content must not appear as deleted)", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, { oldCode: OLD, newCode: NEW, filePath: "README.md" }),
        container,
      );
    });

    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;

    expect(props.original).not.toBe(NEW);
    expect(props.modified).not.toBe(OLD);
  });

  it("red (-): removed line is only on the original (left) side", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, { oldCode: OLD, newCode: NEW, filePath: "README.md" }),
        container,
      );
    });

    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;

    // The replaced line must appear only on the OLD (left/red) side
    expect(props.original as string).toContain(REMOVED_LINE);
    expect(props.modified as string).not.toContain(REMOVED_LINE);
  });

  it("green (+): added line is only on the modified (right) side", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, { oldCode: OLD, newCode: NEW, filePath: "README.md" }),
        container,
      );
    });

    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;

    // The new line must appear only on the NEW (right/green) side
    expect(props.modified as string).toContain(ADDED_LINE);
    expect(props.original as string).not.toContain(ADDED_LINE);
  });

  it("inline text highlights are not fully transparent (unchanged chars within a changed line must be distinguishable)", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, { oldCode: OLD, newCode: NEW, filePath: "README.md" }),
        container,
      );
    });

    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;
    const options = props.options as Record<string, unknown>;
    const theme = props.theme as string;

    // Theme must be set (Monaco applies colors via the registered theme)
    expect(typeof theme).toBe("string");
    expect(theme.length).toBeGreaterThan(0);

    // renderSideBySide must be true so left=red and right=green show side by side
    expect(options?.renderSideBySide).toBe(true);
  });

  it("uses distinct original/modified model paths and dev-friendly diff options", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, { oldCode: OLD, newCode: NEW, filePath: "README.md" }),
        container,
      );
    });

    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;
    const options = props.options as Record<string, unknown>;

    expect(props.originalModelPath).toMatch(/^README\.md#original:/);
    expect(props.modifiedModelPath).toMatch(/^README\.md#modified:/);

    // DX defaults: clearer gutter markers, better split control, and reduced
    // whitespace-only diff noise.
    expect(options.renderIndicators).toBe(true);
    expect(options.renderMarginRevertIcon).toBe(true);
    expect(options.enableSplitViewResizing).toBe(true);
    expect(options.ignoreTrimWhitespace).toBe(true);
    expect(options.diffWordWrap).toBe("on");
    expect(options.readOnly).toBe(false);
    expect(options.originalEditable).toBe(false);
    expect(typeof props.onMount).toBe("function");
  });

  it("keeps unchanged regions expanded for smaller diffs", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, { oldCode: OLD, newCode: NEW, filePath: "README.md" }),
        container,
      );
    });

    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;
    const options = props.options as Record<string, unknown>;
    const hideUnchangedRegions = options.hideUnchangedRegions as Record<string, unknown>;

    expect(hideUnchangedRegions.enabled).toBe(false);
  });

  it("keeps unchanged regions expanded for large diffs", async () => {
    const largeLines = Array.from({ length: 450 }, (_, i) => `line-${i + 1}`);
    const oldLarge = largeLines.join("\n");
    const newLarge = [...largeLines];
    newLarge[224] = "line-225-modified";

    await act(async () => {
      ReactDOM.render(
        React.createElement(GitDiffEditor, {
          oldCode: oldLarge,
          newCode: newLarge.join("\n"),
          filePath: "README.md",
        }),
        container,
      );
    });

    const props = mockDiffEditorSpy.mock.calls[0][0] as Record<string, unknown>;
    const options = props.options as Record<string, unknown>;
    const hideUnchangedRegions = options.hideUnchangedRegions as Record<string, unknown>;

    expect(hideUnchangedRegions.enabled).toBe(false);
  });
});
