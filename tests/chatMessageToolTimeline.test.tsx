/**
 * @jest-environment jsdom
 */

import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  AuiProvider,
  ExternalThread,
  MessageByIndexProvider,
  ThreadPrimitive,
  type ExternalThreadMessage,
  useAui,
} from "@assistant-ui/react";

jest.mock("../src/styles/ChatMessage.css", () => ({}), { virtual: true });
jest.mock("../src/styles/CodeReference.css", () => ({}), { virtual: true });
jest.mock("../src/styles/AgentTimeline.css", () => ({}), { virtual: true });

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

const AssistantUiTestHarness = ({ children }: { children: React.ReactNode }) => {
  const aui = useAui({
    thread: ExternalThread({
      messages: ([
        {
          id: "test-message",
          role: "assistant",
          content: [{ type: "text", text: "" }],
          attachments: [],
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          metadata: { custom: {} },
          status: { type: "complete", reason: "stop" },
        },
      ] as unknown) as ExternalThreadMessage[],
      isRunning: false,
      isSendDisabled: false,
    }),
  });

  return (
    <AuiProvider value={aui}>
      <ThreadPrimitive.ViewportProvider>
        <MessageByIndexProvider index={0}>{children}</MessageByIndexProvider>
      </ThreadPrimitive.ViewportProvider>
    </AuiProvider>
  );
};

const renderChatMessage = (
  root: Root,
  props: React.ComponentProps<typeof ChatMessage>,
) => {
  root.render(
    React.createElement(
      AssistantUiTestHarness,
      null,
      React.createElement(ChatMessage, props),
    ),
  );
};

const expandTaskGroupIfCollapsed = async (container: HTMLDivElement) => {
  const toggle = container.querySelector(".atl-task-toggle") as HTMLButtonElement | null;
  if (!toggle || toggle.getAttribute("aria-expanded") === "true") {
    return;
  }

  await act(async () => {
    toggle.click();
    await Promise.resolve();
  });
};

describe("ChatMessage tool activity timeline", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    globalOpenedDiffs.clear();
  });

  afterEach(() => {
    root.unmount();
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
      renderChatMessage(root, {
        children: "I’ve finished the inspection and I’m ready to help.",
        turn,
      });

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
      renderChatMessage(root, {
        children: "",
        turn,
      });

      await Promise.resolve();
    });

    await expandTaskGroupIfCollapsed(container);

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
      renderChatMessage(root, {
        children: "",
        turn,
      });

      await Promise.resolve();
    });

    await expandTaskGroupIfCollapsed(container);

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
      renderChatMessage(root, {
        children: "",
        turn,
      });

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
      renderChatMessage(root, {
        children: "",
        turn,
      });

      await Promise.resolve();
    });

    const text = container.textContent || "";
    expect(text).toContain("Working");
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
      renderChatMessage(root, baseProps);
      await Promise.resolve();
    });

    let text = container.textContent || "";
    expect(text).toContain("Reading");
    expect(text).toContain("ChatBot.tsx, lines 1 to 12");
    expect(text).toContain("Processing");

    await act(async () => {
      renderChatMessage(root, {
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
      });
      await Promise.resolve();
    });

    await expandTaskGroupIfCollapsed(container);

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
      renderChatMessage(root, {
        children: "",
        turn: streamingTurn,
      });

      await Promise.resolve();
    });

    let text = container.textContent || "";
    expect(text).toContain("Working");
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
      renderChatMessage(root, {
        children: "",
        turn: completedTurn,
      });

      await Promise.resolve();
    });

    text = container.textContent || "";
    expect(text).toContain("Used 1 tool action");
    expect(text).not.toContain("Thinking");
    expect(text).not.toContain("Processing");
  });

  it("keeps animated plain-streaming spans hidden but exposes readable text for assistive tech", async () => {
    const streamedText = "First sentence. Second sentence.";

    await act(async () => {
      renderChatMessage(root, {
        children: streamedText,
        isLoading: true,
        isStreaming: true,
        isComplete: false,
      });

      await Promise.resolve();
    });

    const animatedSentenceList = container.querySelector(".chat-streaming-sentence-list");
    expect(animatedSentenceList?.getAttribute("aria-hidden")).toBe("true");

    const srAlternative = container.querySelector(".chat-streaming-plain-text-a11y");
    expect(srAlternative).not.toBeNull();
    expect(srAlternative?.textContent).toContain(streamedText);
    expect(srAlternative?.getAttribute("aria-live")).toBe("off");
  });

  it("renders fenced code cards without nesting their div wrapper in a pre element", async () => {
    await act(async () => {
      renderChatMessage(root, {
        children: "```ts\nconst answer = 42;\n```",
      });

      await Promise.resolve();
    });

    expect(container.querySelector(".code-block-container")).not.toBeNull();
    expect(container.querySelector("pre .code-block-container")).toBeNull();
  });

  it("renders inline code as inline text rather than a code card", async () => {
    await act(async () => {
      renderChatMessage(root, {
        children: "The value is `block_ads`, not `sound`.",
      });

      await Promise.resolve();
    });

    expect(container.querySelectorAll(".code-block-container")).toHaveLength(0);
    expect(container.querySelectorAll("p code")).toHaveLength(2);
  });
});
