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
  buildCompletionSignalCommand,
  getTerminalFontSize,
  sanitizeTerminalOutputForDisplay,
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

describe("sanitizeTerminalOutputForDisplay", () => {
  it("normalizes line endings and strips control characters", () => {
    const output = "line1\r\nline2\rline3\u0000\u0008\u000B\u000C";

    expect(sanitizeTerminalOutputForDisplay(output)).toBe("line1\nline2\nline3");
  });

  it("strips ANSI escape sequences", () => {
    const output = "\u001b[31merror\u001b[0m\n\u001b[32mok\u001b[0m";

    expect(sanitizeTerminalOutputForDisplay(output)).toBe("error\nok");
  });

  it("strips hidden OSC 633 completion signals from terminal output", () => {
    const output = "build output\n\u001b]633;D;0\u0007\nnext line";

    expect(sanitizeTerminalOutputForDisplay(output)).toBe("build output\n\nnext line");
  });
});

describe("buildCompletionSignalCommand", () => {
  it("emits a hidden OSC completion signal on POSIX shells", () => {
    expect(buildCompletionSignalCommand()).toContain("printf");
    expect(buildCompletionSignalCommand()).toContain("633;D;");
  });

  it("emits a Windows completion signal on PowerShell", () => {
    const originalPlatform = Object.getOwnPropertyDescriptor(window.navigator, "platform");

    Object.defineProperty(window.navigator, "platform", {
      configurable: true,
      value: "Win32",
    });

    try {
      const command = buildCompletionSignalCommand();
      expect(command).toContain("[Console]::Write");
      expect(command).toContain("633;D;");
    } finally {
      if (originalPlatform) {
        Object.defineProperty(window.navigator, "platform", originalPlatform);
      } else {
        Reflect.deleteProperty(window.navigator, "platform");
      }
    }
  });
});
