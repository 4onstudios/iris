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
  filterTerminalDisplayChunk,
  getTerminalFontSize,
  sanitizeTerminalOutputForDisplay,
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

  it("strips the echoed marker command when a bare carriage return precedes the prompt", () => {
    const output =
      "74 files changed\r\n" +
      '\r(base) user@host customer-client % printf "\\n__IRIS_CMD_DONE_123_abc__:%s\\n" "$?"\r\n' +
      "__IRIS_CMD_DONE_123_abc__:0\r\n" +
      "(base) user@host customer-client % ";

    const stripped = stripCompletionMarkerLinesForDisplay(output);

    expect(stripped).not.toContain("__IRIS_CMD_DONE_");
    expect(stripped).toContain("74 files changed");
    expect(stripped).toContain("(base) user@host customer-client % ");
  });
});

describe("sanitizeTerminalOutputForDisplay", () => {
  it("removes internal completion marker command and result lines from snapshots", () => {
    const output = [
      "normal output\r\n",
      '% printf "\\n__IRIS_CMD_DONE_123_abc__:%s\\n" "$?"\r\n',
      "__IRIS_CMD_DONE_123_abc__:0\r\n",
      "% ",
    ].join("");

    expect(sanitizeTerminalOutputForDisplay(output)).toBe("normal output\n% ");
  });
});

describe("buildCompletionMarkerCommand", () => {
  it("starts the Windows completion marker on its own line", () => {
    const originalPlatform = Object.getOwnPropertyDescriptor(window.navigator, "platform");

    Object.defineProperty(window.navigator, "platform", {
      configurable: true,
      value: "Win32",
    });

    try {
      expect(buildCompletionMarkerCommand("__IRIS_CMD_DONE_123_abc__")).toContain(
        'Write-Output "`n__IRIS_CMD_DONE_123_abc__:$__irisExit"',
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

describe("filterTerminalDisplayChunk", () => {
  it("removes completion marker lines when the token is split across emitted chunks", () => {
    const first = filterTerminalDisplayChunk(
      'normal output\r\n% printf "\\n__IRIS',
      "",
    );

    expect(first.display).toBe("normal output\r\n");
    expect(first.carryover).toBe('% printf "\\n__IRIS');

    const second = filterTerminalDisplayChunk(
      '_CMD_DONE_123_abc__:%s\\n" "$?"\r\n__IRIS_CMD_DONE_123_abc__:0\r\n% ',
      first.carryover,
    );

    expect(second.display).toBe("% ");
    expect(second.carryover).toBe("");
  });

  it("does not hold back ordinary input that is not part of a marker", () => {
    const result = filterTerminalDisplayChunk("% printf hello", "");

    expect(result.display).toBe("% printf hello");
    expect(result.carryover).toBe("");
  });

  it("does not hold back short ordinary suffixes like __I", () => {
    const result = filterTerminalDisplayChunk("ordinary text __I", "");

    expect(result.display).toBe("ordinary text __I");
    expect(result.carryover).toBe("");
  });

  it("does not hold back ordinary output ending with __IR", () => {
    const result = filterTerminalDisplayChunk("ordinary text __IR", "");

    expect(result.display).toBe("ordinary text __IR");
    expect(result.carryover).toBe("");
  });

  it("holds back a marker line split at the sentinel start", () => {
    const first = filterTerminalDisplayChunk("normal output\r\n__IR", "");

    expect(first.display).toBe("normal output\r\n");
    expect(first.carryover).toBe("__IR");

    const second = filterTerminalDisplayChunk(
      "IS_CMD_DONE_123_abc__:0\r\n% ",
      first.carryover,
    );

    expect(second.display).toBe("% ");
    expect(second.carryover).toBe("");
  });

  it("holds back marker command chunks split at the short contextual prefix", () => {
    const first = filterTerminalDisplayChunk(
      'normal output\r\n% printf "\\n__',
      "",
    );

    expect(first.display).toBe("normal output\r\n");
    expect(first.carryover).toBe('% printf "\\n__');

    const second = filterTerminalDisplayChunk(
      'IRIS_CMD_DONE_123_abc__:%s\\n" "$?"\r\n__IRIS_CMD_DONE_123_abc__:0\r\n% ',
      first.carryover,
    );

    expect(second.display).toBe("% ");
    expect(second.carryover).toBe("");
  });

  it("holds back marker command chunks split at a single underscore", () => {
    const first = filterTerminalDisplayChunk(
      'normal output\r\n% printf "\\n_',
      "",
    );

    expect(first.display).toBe("normal output\r\n");
    expect(first.carryover).toBe('% printf "\\n_');

    const second = filterTerminalDisplayChunk(
      '_IRIS_CMD_DONE_123_abc__:%s\\n" "$?"\r\n__IRIS_CMD_DONE_123_abc__:0\r\n% ',
      first.carryover,
    );

    expect(second.display).toBe("% ");
    expect(second.carryover).toBe("");
  });

  it("holds back marker command chunks split before sentinel starts", () => {
    const first = filterTerminalDisplayChunk(
      "normal output\r\n% printf ",
      "",
    );

    expect(first.display).toBe("normal output\r\n");
    expect(first.carryover).toBe("% printf ");

    const second = filterTerminalDisplayChunk(
      '"\\n__IRIS_CMD_DONE_123_abc__:%s\\n" "$?"\r\n__IRIS_CMD_DONE_123_abc__:0\r\n% ',
      first.carryover,
    );

    expect(second.display).toBe("% ");
    expect(second.carryover).toBe("");
  });

  it("does not treat bare carriage returns as terminated lines", () => {
    const result = filterTerminalDisplayChunk("progress 10%\rprogress 20%", "");

    expect(result.display).toBe("progress 10%\rprogress 20%");
    expect(result.carryover).toBe("");
  });
});
