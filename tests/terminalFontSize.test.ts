/**
 * @jest-environment jsdom
 */

jest.mock("xterm", () => ({
  Terminal: jest.fn(),
}));

jest.mock("../src/styles/Xterm.css", () => ({}), { virtual: true });
jest.mock("../src/styles/TerminalPanel.css", () => ({}), { virtual: true });
jest.mock("../src/styles/TerminalSecurity.css", () => ({}), { virtual: true });

jest.mock("xterm-addon-fit", () => ({
  FitAddon: jest.fn(),
}));

jest.mock("xterm-addon-web-links", () => ({
  WebLinksAddon: jest.fn(),
}));

jest.mock("@tauri-apps/api/core", () => ({
  invoke: jest.fn(),
}));

jest.mock("@tauri-apps/api/event", () => ({
  listen: jest.fn(),
}));

jest.mock("@tauri-apps/api/path", () => ({
  isAbsolute: jest.fn(),
}));

jest.mock("../src/contexts/ObservabilityContext", () => ({
  useObservability: () => ({ logs: [] }),
}));

jest.mock("../src/contexts/ThemeContext", () => ({
  useTheme: () => ({ mode: "dark" }),
}));

jest.mock("../src/library/tauri", () => ({
  fileSystem: {},
}));

jest.mock("../src/components/icons", () => ({
  Folder: "Folder",
  Warning: "Warning",
  Zap: "Zap",
  Edit: "Edit",
}));

const cssVars: Record<string, string> = {
  "--app-chat-terminal-font-size-base": "10",
};

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({
    getPropertyValue: (name: string) => cssVars[name] || "",
  }),
});

import {
  getTerminalFontSize,
  stripCompletionMarkerLinesForDisplay,
} from "../src/components/TerminalPanel";

describe("getTerminalFontSize", () => {
  it("uses CSS terminal base font-size variable", () => {
    cssVars["--app-chat-terminal-font-size-base"] = "13";

    expect(getTerminalFontSize(0)).toBe(13);
    expect(getTerminalFontSize(2)).toBe(19);
  });

  it("falls back to default base size when CSS value is invalid", () => {
    cssVars["--app-chat-terminal-font-size-base"] = "invalid";

    expect(getTerminalFontSize(0)).toBe(10);
  });

  it("falls back to default base size when CSS value is non-positive", () => {
    cssVars["--app-chat-terminal-font-size-base"] = "0";

    expect(getTerminalFontSize(0)).toBe(10);
  });
});

describe("stripCompletionMarkerLinesForDisplay", () => {
  it("removes internal completion marker command and result lines", () => {
    const output = [
      "normal output\r\n",
      "% printf \\\"\\\\n__IRIS_CMD_DONE_123_abc__:%s\\\\n\\\" \\\"$?\\\"\r\n",
      "__IRIS_CMD_DONE_123_abc__:0\r\n",
      "% ",
    ].join("");

    expect(stripCompletionMarkerLinesForDisplay(output)).toBe(
      "normal output\r\n% ",
    );
  });

  it("leaves ordinary terminal output unchanged", () => {
    const output = "npm test\r\nPASS tests/example.test.ts\r\n";

    expect(stripCompletionMarkerLinesForDisplay(output)).toBe(output);
  });
});
