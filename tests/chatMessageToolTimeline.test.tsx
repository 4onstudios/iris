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
jest.mock("../src/components/FileChangesSummary", () => () => null);
jest.mock("../src/components/CommandConfirmation", () => ({
  CommandConfirmationMessage: () => null,
}));
jest.mock("../src/components/LazySyntaxHighlighter", () => () => null);

// framer-motion ships ESM and uses browser APIs that are noisy under jsdom.
// Replace motion.* elements and AnimatePresence with simple pass-through hosts
// so the timeline still renders its text content for assertions.
jest.mock("framer-motion", () => {
  const React = require("react");
  const passthrough = (tag: string) =>
    React.forwardRef((props: any, ref: any) => {
      const { children, className } = props;
      return React.createElement(tag, { ref, className }, children);
    });
  const motion = new Proxy(
    {},
    {
      get: (_target, key: string) => passthrough(String(key)),
    },
  );
  return {
    __esModule: true,
    motion,
    AnimatePresence: ({ children }: any) =>
      React.createElement(React.Fragment, null, children),
  };
});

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

import ChatMessage, { globalOpenedDiffs } from "../src/containers/ChatMessage";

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

  it("injects a 'Read' activity row with file + line detail into the chat", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "",
          isLoading: true,
          toolResults: [
            {
              name: "read_file",
              args: {
                filePath: "src/containers/ChatBot.tsx",
                startLine: 10,
                endLine: 42,
              },
              status: "completed",
              result: { success: true },
            },
          ],
        }),
        container,
      );

      await Promise.resolve();
    });

    const text = container.textContent || "";
    expect(text).toContain("Read");
    expect(text).toContain("ChatBot.tsx, lines 10 to 42");
  });

  it("shows an in-progress tool and the streaming 'Processing' tail", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "",
          isLoading: true,
          toolResults: [
            {
              name: "run_in_terminal",
              args: { command: "npm test" },
              status: "in_progress",
              result: null,
            },
          ],
        }),
        container,
      );

      await Promise.resolve();
    });

    const text = container.textContent || "";
    // Verb for terminal commands + the live "Processing" tail while streaming.
    expect(text).toContain("Ran");
    expect(text).toContain("npm test");
    expect(text).toContain("Processing");
  });

  it("renders the agent thinking row before the tool activity", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "",
          isLoading: true,
          thoughtSteps: ["Inspecting the failing test", "Planning the fix"],
          toolResults: [
            {
              name: "grep_search",
              args: { query: "renderToolStatus" },
              status: "completed",
              result: { success: true },
            },
          ],
        }),
        container,
      );

      await Promise.resolve();
    });

    const text = container.textContent || "";
    expect(text).toContain("Thought through 2 steps");
    expect(text).toContain("Searched for text in");
  });

  it("updates timeline when tool status transitions from pending to completed", async () => {
    const baseProps = {
      children: "",
      isLoading: true,
      toolResults: [
        {
          name: "read_file",
          args: {
            filePath: "src/containers/ChatBot.tsx",
            startLine: 1,
            endLine: 12,
          },
          status: "pending",
          result: null,
        },
      ],
    };

    await act(async () => {
      ReactDOM.render(React.createElement(ChatMessage, baseProps), container);
      await Promise.resolve();
    });

    let text = container.textContent || "";
    expect(text).toContain("Read");
    expect(text).toContain("ChatBot.tsx, lines 1 to 12");
    expect(text).toContain("Processing");

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          ...baseProps,
          isLoading: false,
          isComplete: true,
          toolResults: [
            {
              name: "read_file",
              args: {
                filePath: "src/containers/ChatBot.tsx",
                startLine: 1,
                endLine: 12,
              },
              status: "completed",
              result: { success: true },
            },
          ],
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
});
