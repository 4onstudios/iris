/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

jest.mock("../src/styles/RegexSearchResults.css", () => ({}), { virtual: true });
jest.mock("../src/styles/ChatMessage.css", () => ({}), { virtual: true });
jest.mock("../src/styles/CodeReference.css", () => ({}), { virtual: true });
jest.mock("../src/styles/AgentTimeline.css", () => ({}), { virtual: true });

jest.mock("../src/components/RegexSearchResults", () => () => null);
jest.mock("../src/components/ToolStatus", () => ({
  ToolStatusGroup: () => null,
}));
jest.mock("../src/components/CodeReference", () => ({
  __esModule: true,
  default: () => null,
  CodeReferenceGroup: () => null,
}));
jest.mock("../src/components/FileChangesSummary", () => () => null, { virtual: true });
jest.mock("../src/components/CommandConfirmation", () => ({
  CommandConfirmationMessage: () => null,
}));
jest.mock("../src/components/LazySyntaxHighlighter", () => () => null);

// Suppress fun working-message randomness so label assertions are deterministic.
jest.mock("../src/library/chatWorkingPhrases", () => ({
  ...jest.requireActual("../src/library/chatWorkingPhrases"),
  maybePickFunWorkingMessage: () => undefined,
}));

// react-virtuoso is not exercised while streaming, but mock it defensively so
// the import resolves cleanly in the test environment.
jest.mock("react-virtuoso", () => {
  const React = require("react");
  return {
    __esModule: true,
    Virtuoso: ({ totalCount, itemContent }: any) =>
      React.createElement(
        "div",
        null,
        Array.from({ length: totalCount }).map((_, i) =>
          React.createElement("div", { key: i }, itemContent(i)),
        ),
      ),
  };
});

import ChatMessage, {
  globalOpenedDiffs,
  type ChatTurn,
} from "../src/containers/ChatMessage";

describe("ChatMessage tool activity timeline", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    globalOpenedDiffs.clear();
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    globalOpenedDiffs.clear();
    jest.restoreAllMocks();
  });

  it("wraps assistant turns in a structured response shell for polished agent-style rendering", async () => {
    const turn: ChatTurn = {
      id: "t-shell",
      role: "assistant",
      state: "complete",
      timeline: {
        events: [
          {
            id: "e-shell",
            kind: "tool",
            label: "Inspecting",
            detail: "project files",
            status: "done",
          },
        ],
      },
    };

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "I’ve finished the inspection and I’m ready to help.",
          turn,
        }),
        container,
      );

      await Promise.resolve();
    });

    expect(container.querySelector(".assistant-response-shell")).not.toBeNull();
    expect(container.querySelector(".assistant-response-body")).not.toBeNull();
  });

  it("injects a 'Read' activity row with file + line detail into the chat", async () => {
    const turn: ChatTurn = {
      id: "t-read",
      role: "assistant",
      state: "complete",
      timeline: {
        events: [
          {
            id: "e-read",
            kind: "read",
            label: "Read",
            detail: "ChatBot.tsx, lines 10 to 42",
            status: "done",
          },
        ],
      },
    };

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "",
          turn,
        }),
        container,
      );

      await Promise.resolve();
    });

    const text = container.textContent || "";
    expect(text).toContain("Read");
    expect(text).toContain("ChatBot.tsx, lines 10 to 42");
  });

  it("renders +/− diff stats on edit rows like VS Code chat", async () => {
    const turn: ChatTurn = {
      id: "t-edit",
      role: "assistant",
      state: "complete",
      timeline: {
        events: [
          {
            id: "e-edit",
            kind: "edit",
            label: "Edited",
            detail: "diffSession.ts",
            diffAdded: 12,
            diffRemoved: 1,
            status: "done",
          },
        ],
      },
    };

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "",
          turn,
        }),
        container,
      );

      await Promise.resolve();
    });

    expect(container.querySelector(".atl-diff-stat-added")?.textContent).toBe("+12");
    expect(container.querySelector(".atl-diff-stat-removed")?.textContent).toBe("−1");
    expect(container.textContent).toContain("diffSession.ts");
  });

  it("shows an in-progress tool and the streaming 'Processing' tail", async () => {
    const turn: ChatTurn = {
      id: "t-run",
      role: "assistant",
      state: "streaming",
      timeline: {
        events: [
          {
            id: "e-run",
            kind: "command",
            label: "Running",
            detail: "npm test",
            status: "running",
          },
        ],
      },
    };

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "",
          turn,
        }),
        container,
      );

      await Promise.resolve();
    });

    const text = container.textContent || "";
    // Verb for terminal commands + the live "Processing" tail while streaming.
    expect(text).toContain("Running");
    expect(text).toContain("npm test");
    expect(text).toContain("Processing");
  });

  it("renders the agent thinking row before the tool activity", async () => {
    const turn: ChatTurn = {
      id: "t-think",
      role: "assistant",
      state: "streaming",
      timeline: {
        events: [
          {
            id: "e-search",
            kind: "search",
            label: "Searching",
            detail: "renderToolStatus",
            status: "running",
          },
        ],
        thinking: ["Inspecting the failing test", "Planning the fix"],
      },
    };

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "",
          turn,
        }),
        container,
      );

      await Promise.resolve();
    });

    const text = container.textContent || "";
    expect(text).toContain("Thinking");
    expect(text).toContain("Searching");
  });

  it("updates timeline when tool status transitions from pending to completed", async () => {
    const baseProps = {
      children: "",
      turn: {
        id: "t-transition",
        role: "assistant",
        state: "streaming",
        timeline: {
          events: [
            {
              id: "e-read-pending",
              kind: "read",
              label: "Reading",
              detail: "ChatBot.tsx, lines 1 to 12",
              status: "running",
            },
          ],
        },
      } as ChatTurn,
    };

    await act(async () => {
      ReactDOM.render(React.createElement(ChatMessage, baseProps), container);
      await Promise.resolve();
    });

    let text = container.textContent || "";
    expect(text).toContain("Reading");
    expect(text).toContain("ChatBot.tsx, lines 1 to 12");
    expect(text).toContain("Processing");

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          ...baseProps,
          turn: {
            id: "t-transition",
            role: "assistant",
            state: "complete",
            timeline: {
              events: [
                {
                  id: "e-read-done",
                  kind: "read",
                  label: "Read",
                  detail: "ChatBot.tsx, lines 1 to 12",
                  status: "done",
                },
              ],
            },
          } as ChatTurn,
        }),
        container,
      );
      await Promise.resolve();
    });

    text = container.textContent || "";
    expect(text).toContain("Read");
    expect(text).toContain("ChatBot.tsx, lines 1 to 12");
    expect(text).not.toContain("Processing");
  });

  it("collapses thinking summary once the turn is complete", async () => {
    const streamingTurn: ChatTurn = {
      id: "t-loop-guard",
      role: "assistant",
      state: "streaming",
      timeline: {
        events: [
          {
            id: "e-read-live",
            kind: "read",
            label: "Reading",
            detail: "README.md",
            status: "running",
          },
        ],
        thinking: ["Inspecting repository files"],
      },
    };

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "",
          turn: streamingTurn,
        }),
        container,
      );

      await Promise.resolve();
    });

    let text = container.textContent || "";
    expect(text).toContain("Thinking");
    expect(text).toContain("Processing");

    const completedTurn: ChatTurn = {
      ...streamingTurn,
      state: "complete",
      timeline: {
        events: [
          {
            id: "e-read-live",
            kind: "read",
            label: "Read",
            detail: "README.md",
            status: "done",
          },
        ],
        thinking: ["Inspecting repository files"],
      },
    };

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "",
          turn: completedTurn,
        }),
        container,
      );

      await Promise.resolve();
    });

    text = container.textContent || "";
    expect(text).toContain("Thought for a moment");
    expect(text).not.toContain("Thinking");
    expect(text).not.toContain("Processing");
  });

});
