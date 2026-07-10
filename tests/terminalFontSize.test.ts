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
  buildCompletionMarkerCommand,
  getTerminalFontSize,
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

describe("buildCompletionMarkerCommand", () => {
  it("does not prepend an extra newline before Windows completion marker output", () => {
    const originalPlatform = Object.getOwnPropertyDescriptor(
      window.navigator,
      "platform",
    );

    Object.defineProperty(window.navigator, "platform", {
      configurable: true,
      value: "Win32",
    });

    try {
      expect(buildCompletionMarkerCommand("__IRIS_CMD_DONE_TEST__")).toContain(
        'Write-Output "__IRIS_CMD_DONE_TEST__:$__irisExit"',
      );
      expect(buildCompletionMarkerCommand("__IRIS_CMD_DONE_TEST__")).not.toContain(
        'Write-Output "`n__IRIS_CMD_DONE_TEST__:$__irisExit"',
      );
    } finally {
      if (originalPlatform) {
        Object.defineProperty(window.navigator, "platform", originalPlatform);
      } else {
        Reflect.deleteProperty(window.navigator, "platform");
      }
    }
  });
});
