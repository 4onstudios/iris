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
jest.mock("../src/library/tauri", () => ({
  isTauri: jest.fn(() => false),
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
  "--app-code-font-size-base": "12",
};

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({
    getPropertyValue: (name: string) => cssVars[name] || "",
  }),
});

import {
  getActiveLineIndicatorColor,
  getCodeEditorFontSizePx,
  getSharedMonacoEditorOptions,
  getMonacoOverflowWidgetOptions,
  getScrollThumbLine,
} from "../src/containers/CodeEditor";
import { isTauri } from "../src/library/tauri";

describe("getCodeEditorFontSizePx", () => {
  it("uses CSS base font size variable", () => {
    cssVars["--app-code-font-size-base"] = "13";

    expect(getCodeEditorFontSizePx(0)).toBe(13);
    expect(getCodeEditorFontSizePx(2)).toBe(18.72);
  });

  it("falls back to default base size when CSS value is invalid", () => {
    cssVars["--app-code-font-size-base"] = "not-a-number";

    expect(getCodeEditorFontSizePx(0)).toBe(12);
  });

  it("falls back to default base size when CSS value is non-positive", () => {
    cssVars["--app-code-font-size-base"] = "0";

    expect(getCodeEditorFontSizePx(0)).toBe(12);
  });
});

describe("getSharedMonacoEditorOptions", () => {
  it("moves the caret immediately when the editor is clicked", () => {
    const options = getSharedMonacoEditorOptions(0) as {
      cursorSmoothCaretAnimation?: string;
    };
    expect(options.cursorSmoothCaretAnimation).toBe("off");
  });

  it("disables editor mouse wheel zoom by default", () => {
    const options = getSharedMonacoEditorOptions(0) as { mouseWheelZoom?: boolean };
    expect(options.mouseWheelZoom).toBe(false);
  });

  it("enables editor mouse wheel zoom when explicitly configured", () => {
    const options = getSharedMonacoEditorOptions(0, { mouseWheelZoom: true }) as {
      mouseWheelZoom?: boolean;
    };
    expect(options.mouseWheelZoom).toBe(true);
  });
});

describe("getMonacoOverflowWidgetOptions", () => {
  it("uses body-mounted fixed widgets in the browser", () => {
    (isTauri as jest.Mock).mockReturnValue(false);

    expect(getMonacoOverflowWidgetOptions()).toEqual({
      fixedOverflowWidgets: true,
      overflowWidgetsDomNode: document.body,
    });
  });

  it("uses body-mounted fixed widgets in Tauri desktop mode", () => {
    (isTauri as jest.Mock).mockReturnValue(true);

    expect(getMonacoOverflowWidgetOptions()).toEqual({
      fixedOverflowWidgets: true,
      overflowWidgetsDomNode: document.body,
    });
  });
});

describe("getActiveLineIndicatorColor", () => {
  it("uses a semi-transparent version of the resolved theme secondary text", () => {
    expect(getActiveLineIndicatorColor("dark")).toBe("rgba(197, 208, 221, 0.45)");
    expect(getActiveLineIndicatorColor("light")).toBe("rgba(66, 66, 66, 0.45)");
  });

  it("falls back to the default theme for unknown modes", () => {
    expect(getActiveLineIndicatorColor("unknown-mode")).toBe(
      "rgba(197, 208, 221, 0.45)",
    );
  });
});

describe("getScrollThumbLine", () => {
  it("maps the top scroll position to the first line", () => {
    expect(getScrollThumbLine(0, 1000, 200, 400)).toBe(1);
  });

  it("maps the bottom scroll position to the last line", () => {
    expect(getScrollThumbLine(800, 1000, 200, 400)).toBe(400);
  });

  it("maps an intermediate thumb position proportionally", () => {
    expect(getScrollThumbLine(400, 1000, 200, 400)).toBe(201);
  });

  it("returns the first line when content is not scrollable", () => {
    expect(getScrollThumbLine(0, 200, 200, 400)).toBe(1);
  });

  it("returns undefined when the model has no lines", () => {
    expect(getScrollThumbLine(0, 1000, 200, 0)).toBeUndefined();
  });
});
