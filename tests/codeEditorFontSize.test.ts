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
  "--app-code-font-size-base": "11",
};

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({
    getPropertyValue: (name: string) => cssVars[name] || "",
  }),
});

import { getCodeEditorFontSizePx, getMonacoOverflowWidgetOptions } from "../src/containers/CodeEditor";
import { isTauri } from "../src/library/tauri";

describe("getCodeEditorFontSizePx", () => {
  it("uses CSS base font size variable", () => {
    cssVars["--app-code-font-size-base"] = "13";

    expect(getCodeEditorFontSizePx(0)).toBe(13);
    expect(getCodeEditorFontSizePx(2)).toBe(16);
  });

  it("falls back to default base size when CSS value is invalid", () => {
    cssVars["--app-code-font-size-base"] = "not-a-number";

    expect(getCodeEditorFontSizePx(0)).toBe(11);
  });

  it("falls back to default base size when CSS value is non-positive", () => {
    cssVars["--app-code-font-size-base"] = "0";

    expect(getCodeEditorFontSizePx(0)).toBe(11);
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
