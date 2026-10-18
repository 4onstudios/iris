/**
 * @jest-environment jsdom
 */

jest.mock("@xterm/xterm", () => ({
  Terminal: jest.fn(),
}));

jest.mock("../src/terminal/Xterm.css", () => ({}), { virtual: true });
jest.mock("../src/terminal/TerminalPanel.css", () => ({}), { virtual: true });
jest.mock("../src/terminal/TerminalSecurity.css", () => ({}), { virtual: true });

jest.mock("@xterm/addon-fit", () => ({
  FitAddon: jest.fn(),
}));

jest.mock("@xterm/addon-web-links", () => ({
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
  countSubmittedTerminalLines,
  getCommandTaskStatusForCompletion,
  decideWorkspaceSignalForOutput,
  mergeCommandTask,
  parseCompletionSignalFromTerminalChunks,
  parseCompletionSignalFromTerminalOutput,
  parseCwdSignalFromTerminalOutput,
  sanitizeTerminalOutputForDisplay,
} from "../src/terminal/TerminalPanel";
import {
  DEFAULT_TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS,
  loadTerminalAllowOutsideWorkspaceLinks,
  parseTerminalAllowOutsideWorkspaceLinks,
  TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_STORAGE_KEY,
} from "../src/terminal/linkSettings";

describe("getTerminalFontSize", () => {
  it("uses CSS terminal base font-size variable", () => {
    cssVars["--app-chat-terminal-font-size-base"] = "13";

    expect(getTerminalFontSize(0)).toBe(13);
    expect(getTerminalFontSize(2)).toBe(18.72);
  });

  it("falls back to default base size when CSS value is invalid", () => {
    cssVars["--app-chat-terminal-font-size-base"] = "invalid";

    expect(getTerminalFontSize(0)).toBe(12);
  });

  it("falls back to default base size when CSS value is non-positive", () => {
    cssVars["--app-chat-terminal-font-size-base"] = "0";

    expect(getTerminalFontSize(0)).toBe(12);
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

describe("countSubmittedTerminalLines", () => {
  it("counts every line submission while treating CRLF as one submission", () => {
    expect(countSubmittedTerminalLines("touch a\nsleep 1; touch b\n")).toBe(2);
    expect(countSubmittedTerminalLines("touch a\r\nsleep 1\r")).toBe(2);
  });
});

describe("parseCompletionSignalFromTerminalOutput", () => {
  it("detects completion and parses numeric exit code", () => {
    const result = parseCompletionSignalFromTerminalOutput({
      completionSignalBuffer: "build output\n",
      terminalOutputChunk: "\u001b]633;D;17\u0007",
    });

    expect(result.completed).toBe(true);
    expect(result.completionCount).toBe(1);
    expect(result.exitCode).toBe(17);
  });

  it("detects completion when OSC 633 signal arrives across multiple chunks", () => {
    const partial = parseCompletionSignalFromTerminalOutput({
      completionSignalBuffer: "",
      terminalOutputChunk: "some output\n\u001b]633;D;",
    });
    expect(partial.completed).toBe(false);
    expect(partial.completionCount).toBe(0);
    expect(partial.exitCode).toBeUndefined();

    const completed = parseCompletionSignalFromTerminalOutput({
      completionSignalBuffer: partial.completionSignalBuffer,
      terminalOutputChunk: "-3\u0007\nnext",
    });
    expect(completed.completed).toBe(true);
    expect(completed.completionCount).toBe(1);
    expect(completed.exitCode).toBe(-3);
  });

  it("counts and consumes all completion signals in one transport chunk", () => {
    const result = parseCompletionSignalFromTerminalOutput({
      completionSignalBuffer: "",
      terminalOutputChunk: "\u001b]633;D;0\u0007\u001b]633;D;2\u0007",
    });

    expect(result.completed).toBe(true);
    expect(result.completionCount).toBe(2);
    expect(result.exitCode).toBe(2);
    expect(result.completionSignalBuffer).toBe("");
  });
});

describe("parseCompletionSignalFromTerminalChunks", () => {
  it("detects a completion signal that arrived after the previous poll", () => {
    const result = parseCompletionSignalFromTerminalChunks({
      completionSignalBuffer: "still running\n",
      lastBufferedTerminalChunkId: 10,
      terminalChunks: [
        { id: 10, text: "still running\n" },
        { id: 11, text: "\u001b]633;D;0\u0007" },
      ],
    });

    expect(result.completed).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.lastBufferedTerminalChunkId).toBe(11);
  });
});

describe("parseCwdSignalFromTerminalOutput", () => {
  it("parses a cwd signal split across terminal output chunks", () => {
    const partial = parseCwdSignalFromTerminalOutput({
      cwdSignalBuffer: "",
      terminalOutputChunk: "\u001b]633;P;Cwd=/Users/uka/",
    });
    expect(partial.cwd).toBeUndefined();

    const completed = parseCwdSignalFromTerminalOutput({
      cwdSignalBuffer: partial.cwdSignalBuffer,
      terminalOutputChunk: "repo/web\u0007prompt",
    });
    expect(completed.cwd).toBe("/Users/uka/repo/web");
  });
});

describe("terminalLinkSettings", () => {
  it("defaults to allowing outside-workspace links", () => {
    expect(parseTerminalAllowOutsideWorkspaceLinks(undefined)).toBe(
      DEFAULT_TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS,
    );
  });

  it("loads an explicit false value from storage", () => {
    const storage = {
      getItem: (key: string) =>
        key === TERMINAL_ALLOW_OUTSIDE_WORKSPACE_LINKS_STORAGE_KEY
          ? "false"
          : null,
    };
    expect(loadTerminalAllowOutsideWorkspaceLinks(storage)).toBe(false);
  });
});

describe("getCommandTaskStatusForCompletion", () => {
  it("returns completed for zero exit code", () => {
    expect(getCommandTaskStatusForCompletion(0)).toBe("completed");
  });

  it("returns failed for non-zero exit code", () => {
    expect(getCommandTaskStatusForCompletion(2)).toBe("failed");
    expect(getCommandTaskStatusForCompletion(-1)).toBe("failed");
  });

  it("returns completed when exit code is missing", () => {
    expect(getCommandTaskStatusForCompletion(undefined)).toBe("completed");
  });
});

describe("mergeCommandTask", () => {
  const baseTaskFields = {
    command: "npm test",
    commandMarkerId: 12,
    status: "running" as const,
    startedAt: 100,
    finishedAt: undefined,
    inputGeneration: 4,
  };

  it("persists exitCode from patch", () => {
    const merged = mergeCommandTask({
      taskId: "task-1",
      patch: { exitCode: 7 },
      base: baseTaskFields,
      now: 200,
    });

    expect(merged.exitCode).toBe(7);
  });

  it("keeps existing exitCode when patch does not provide one", () => {
    const merged = mergeCommandTask({
      taskId: "task-2",
      patch: { status: "completed" },
      current: {
        taskId: "task-2",
        command: "npm test",
        commandMarkerId: 12,
        status: "running",
        startedAt: 100,
        updatedAt: 150,
        exitCode: 9,
      },
      now: 200,
    });

    expect(merged.exitCode).toBe(9);
  });

  it("falls back to base exitCode when current and patch omit it", () => {
    const merged = mergeCommandTask({
      taskId: "task-3",
      patch: {},
      base: {
        ...baseTaskFields,
        exitCode: 5,
      },
      now: 200,
    });

    expect(merged.exitCode).toBe(5);
  });

  it("preserves input generation from creation through later status updates", () => {
    const created = mergeCommandTask({
      taskId: "task-generation",
      patch: {},
      base: baseTaskFields,
      now: 200,
    });

    const completed = mergeCommandTask({
      taskId: "task-generation",
      patch: { status: "completed" },
      current: created,
      now: 300,
    });

    expect(created.inputGeneration).toBe(4);
    expect(completed.inputGeneration).toBe(4);
  });
});

describe("decideWorkspaceSignalForOutput", () => {
  const COMPLETION = "\u001b]633;D;0\u0007";

  const run = (
    chunks: string[],
    { pendingCount = 1, shellIntegrationDetected = false } = {},
  ) => {
    let state = {
      completionSignalBuffer: "",
      pendingCount,
      shellIntegrationDetected,
    };
    const actions: string[] = [];

    for (const chunk of chunks) {
      const decision = decideWorkspaceSignalForOutput({
        completionSignalBuffer: state.completionSignalBuffer,
        terminalOutputChunk: chunk,
        pendingCount: state.pendingCount,
        shellIntegrationDetected: state.shellIntegrationDetected,
      });
      actions.push(decision.action);
      state = {
        completionSignalBuffer: decision.completionSignalBuffer,
        pendingCount: decision.pendingCount,
        shellIntegrationDetected: decision.shellIntegrationDetected,
      };
    }

    return { actions, state };
  };

  it("does nothing when no command is pending", () => {
    const { actions } = run(["some passive output"], { pendingCount: 0 });
    expect(actions).toEqual(["none"]);
  });

  it("emits as soon as the shell reports completion", () => {
    const { actions, state } = run([`touch new.ts\r\n${COMPLETION}`]);
    expect(actions).toEqual(["emit"]);
    expect(state.pendingCount).toBe(0);
  });

  it("waits for completion instead of idling once shell integration is seen", () => {
    // A quiet command such as `sleep 1; touch new.ts` produces the echo, then
    // nothing for a long time. With integration we must not guess.
    const { actions, state } = run([
      "\u001b]633;A\u0007sleep 1; touch new.ts\r\n",
      "",
    ]);
    expect(actions).toEqual(["cancelFallback", "cancelFallback"]);
    expect(state.pendingCount).toBe(1);
    expect(state.shellIntegrationDetected).toBe(true);
  });

  it("emits when the quiet command finally completes", () => {
    const { actions, state } = run([
      "\u001b]633;A\u0007sleep 1; touch new.ts\r\n",
      COMPLETION,
    ]);
    expect(actions).toEqual(["cancelFallback", "emit"]);
    expect(state.pendingCount).toBe(0);
  });

  it("stays armed after an idle fallback so late output still refreshes", () => {
    // Without shell integration the echo goes quiet before `touch` runs, so the
    // fallback must remain armed to catch the later output.
    const { actions, state } = run([
      "sleep 1; touch new.ts\r\n",
      "$ ",
    ]);
    expect(actions).toEqual(["scheduleFallback", "scheduleFallback"]);
    expect(state.pendingCount).toBe(1);
  });

  it("detects shell integration from any OSC 633 sequence", () => {
    const { state } = run(["\u001b]633;P;Cwd=/workspace\u0007"]);
    expect(state.shellIntegrationDetected).toBe(true);
  });

  it("detects shell integration when the PTY splits the OSC 633 prefix", () => {
    // The PTY can break a chunk anywhere, including mid-escape-sequence. If we
    // only inspected the current chunk the prefix would never match and the
    // next quiet command would fall back to the idle guess.
    const { state } = run(["\u001b]6", "33;P;Cwd=/workspace\u0007"]);
    expect(state.shellIntegrationDetected).toBe(true);
  });

  it("cancels an armed fallback once a split-prefix sequence is reassembled", () => {
    // Regression: the first chunk arms the idle fallback because the prefix is
    // still incomplete. Once the rest arrives we must explicitly cancel that
    // timer, otherwise it fires mid-command and refreshes too early.
    const { actions, state } = run([
      "\u001b]6",
      "33;A\u0007sleep 1; touch new.ts\r\n",
      "",
    ]);
    expect(actions).toEqual([
      "scheduleFallback",
      "cancelFallback",
      "cancelFallback",
    ]);
    expect(state.pendingCount).toBe(1);
    expect(state.shellIntegrationDetected).toBe(true);
  });

  it("treats a parsed completion as proof of shell integration", () => {
    // Even if the prefix was truncated out of the buffer, successfully parsing
    // a completion means the shell is emitting integration sequences.
    const { actions, state } = run([`${COMPLETION}`]);
    expect(actions).toEqual(["emit"]);
    expect(state.shellIntegrationDetected).toBe(true);
  });

  it("consumes a completion observed while no command is pending", () => {
    // executeInTerminal writes bypass term.onData, so their completion is
    // observed here with pendingCount === 0. If the stale sequence stayed in
    // the buffer, the next manual command's first chunk would immediately
    // re-match it and emit before the new command actually finishes.
    const { actions, state } = run([COMPLETION], { pendingCount: 0 });
    expect(actions).toEqual(["none"]);
    expect(state.completionSignalBuffer).toBe("");

    const next = decideWorkspaceSignalForOutput({
      completionSignalBuffer: state.completionSignalBuffer,
      terminalOutputChunk: "echo hi\r\n",
      pendingCount: 1,
      shellIntegrationDetected: state.shellIntegrationDetected,
    });
    expect(next.action).not.toBe("emit");
    expect(next.pendingCount).toBe(1);
  });

  it("emits for a second queued command instead of dropping its completion", () => {
    // Regression: submitting `sleep 1` then `touch new.ts` while `sleep` is
    // still running must leave both commands tracked. A boolean cleared by
    // the first completion would silently discard the touch completion, so
    // the new file would never trigger a refresh.
    const { actions, state } = run(
      [COMPLETION, COMPLETION],
      { pendingCount: 2 },
    );
    expect(actions).toEqual(["emit", "emit"]);
    expect(state.pendingCount).toBe(0);
  });

  it("consumes every queued completion delivered in one chunk", () => {
    const { actions, state } = run(
      [`${COMPLETION}${COMPLETION}`],
      { pendingCount: 2 },
    );

    expect(actions).toEqual(["emit"]);
    expect(state.pendingCount).toBe(0);
  });
});
