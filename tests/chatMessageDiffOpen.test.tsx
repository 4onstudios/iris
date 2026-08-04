/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import {
  AuiProvider,
  ExternalThread,
  MessageByIndexProvider,
  ThreadPrimitive,
  useAui,
  type ExternalThreadMessage,
} from "@assistant-ui/react";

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

// ChatMessage no longer imports eventBus directly — it uses diffEventBridge.
jest.mock("../src/library/diff/diffEventBridge", () => ({
  __esModule: true,
  openDiffTab: jest.fn(),
  closeDiffTab: jest.fn(),
  clearAllDiffs: jest.fn(),
}));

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
import { openDiffTab } from "../src/library/diff";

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
  container: HTMLDivElement,
  props: React.ComponentProps<typeof ChatMessage>,
) => {
  ReactDOM.render(
    <AssistantUiTestHarness>
      <ChatMessage {...props} />
    </AssistantUiTestHarness>,
    container,
  );
};

describe("ChatMessage diff auto-open", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    globalOpenedDiffs.clear();
    (openDiffTab as jest.Mock).mockClear();
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    globalOpenedDiffs.clear();
    jest.restoreAllMocks();
  });

  it("emits OPEN_DIFF_TAB when applyDiff returns a successful diff", async () => {
    const openDiffTabSpy = openDiffTab as jest.Mock;

    await act(async () => {
      renderChatMessage(container, {
        children: "Applied patch",
        toolResults: [
          {
            name: "applyDiff",
            args: { filePath: "src/example.ts" },
            result: {
              success: true,
              filePath: "src/example.ts",
              fileExisted: true,
              oldContent: "const a = 1;\n",
              newContent: "const a = 2;\n",
              linesAdded: 1,
              linesRemoved: 1,
              diff: "--- a/src/example.ts\n+++ b/src/example.ts\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n",
            },
          },
        ],
      });

      await Promise.resolve();
    });

    expect(openDiffTabSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: "src/example.ts",
        originalContent: "const a = 1;\n",
        modifiedContent: "const a = 2;\n",
      }),
    );
  });

  it("emits OPEN_DIFF_TAB again for a second distinct diff on the same file", async () => {
    const openDiffTabSpy = openDiffTab as jest.Mock;

    await act(async () => {
      renderChatMessage(container, {
        children: "Applied first patch",
        toolResults: [
          {
            name: "applyDiff",
            args: { filePath: "src/example.ts" },
            result: {
              success: true,
              filePath: "src/example.ts",
              fileExisted: true,
              oldContent: "const a = 1;\n",
              newContent: "const a = 2;\n",
              linesAdded: 1,
              linesRemoved: 1,
              diff: "--- a/src/example.ts\n+++ b/src/example.ts\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n",
            },
          },
        ],
      });

      await Promise.resolve();
    });

    await act(async () => {
      renderChatMessage(container, {
        children: "Applied second patch",
        toolResults: [
          {
            name: "applyDiff",
            args: { filePath: "src/example.ts" },
            result: {
              success: true,
              filePath: "src/example.ts",
              fileExisted: true,
              oldContent: "const a = 2;\n",
              newContent: "const a = 3;\n",
              linesAdded: 1,
              linesRemoved: 1,
              diff: "--- a/src/example.ts\n+++ b/src/example.ts\n@@ -1 +1 @@\n-const a = 2;\n+const a = 3;\n",
            },
          },
        ],
      });

      await Promise.resolve();
    });

    expect(openDiffTabSpy).toHaveBeenCalledTimes(2);
  });

  it("does not emit OPEN_DIFF_TAB when the mutation payload is incomplete", async () => {
    const openDiffTabSpy = openDiffTab as jest.Mock;

    await act(async () => {
      renderChatMessage(container, {
        children: "Applied patch",
        toolResults: [
          {
            name: "applyDiff",
            args: { filePath: "src/example.ts" },
            result: {
              filePath: "src/example.ts",
              oldContent: "const a = 1;\n",
              newContent: "const a = 2;\n",
              diff: "--- a/src/example.ts\n+++ b/src/example.ts\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n",
            },
          },
        ],
      });

      await Promise.resolve();
    });

    expect(openDiffTabSpy).not.toHaveBeenCalled();
  });

  it("processes a complete payload after a partial result with the same diff", async () => {
    const openDiffTabSpy = openDiffTab as jest.Mock;
    const diff = "--- a/src/example.ts\n+++ b/src/example.ts\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n";

    await act(async () => {
      renderChatMessage(container, {
        children: "Applying patch",
        toolResults: [
          {
            name: "applyDiff",
            args: { filePath: "src/example.ts" },
            result: {
              filePath: "src/example.ts",
              oldContent: "const a = 1;\n",
              newContent: "const a = 2;\n",
              diff,
            },
          },
        ],
      });
      await Promise.resolve();
    });

    expect(openDiffTabSpy).not.toHaveBeenCalled();

    await act(async () => {
      renderChatMessage(container, {
        children: "Applied patch",
        toolResults: [
          {
            name: "applyDiff",
            args: { filePath: "src/example.ts" },
            result: {
              success: true,
              filePath: "src/example.ts",
              fileExisted: true,
              oldContent: "const a = 1;\n",
              newContent: "const a = 2;\n",
              linesAdded: 1,
              linesRemoved: 1,
              diff,
            },
          },
        ],
      });
      await Promise.resolve();
    });

    expect(openDiffTabSpy).toHaveBeenCalledTimes(1);
    expect(openDiffTabSpy).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: "src/example.ts" }),
    );
  });

  it("does not reconstruct a diff from edit tool arguments", async () => {
    const openDiffTabSpy = openDiffTab as jest.Mock;
    openDiffTabSpy.mockClear();

    await act(async () => {
      renderChatMessage(container, {
        children: "Edited file",
        toolResults: [
          {
            name: "mastra_workspace_edit_file",
            args: {
              path: "README.md",
              old_string: "old section\n",
              new_string: "new section\n",
            },
            result: {
              value: {
                summary: "Replaced 1 occurrence in README.md",
              },
            },
          },
        ],
      });

      await Promise.resolve();
    });

    expect(openDiffTabSpy).not.toHaveBeenCalled();
  });

  it("emits OPEN_DIFF_TAB when create_file returns an explicit diff", async () => {
    const openDiffTabSpy = openDiffTab as jest.Mock;

    await act(async () => {
      renderChatMessage(container, {
        children: "Created file",
        toolResults: [
          {
            name: "create_file",
            args: {
              filePath: "notes/todo.md",
              content: "- one\n- two\n",
            },
            result: {
              value: {
                success: true,
                filePath: "notes/todo.md",
                fileExisted: false,
                oldContent: "",
                newContent: "- one\n- two\n",
                linesAdded: 2,
                linesRemoved: 0,
                diff: "--- a/notes/todo.md\n+++ b/notes/todo.md\n@@ -0,0 +1,2 @@\n+- one\n+- two\n",
              },
            },
          },
        ],
      });

      await Promise.resolve();
    });

    expect(openDiffTabSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: "notes/todo.md",
        originalContent: "",
        modifiedContent: "- one\n- two\n",
        fileExisted: false,
      }),
    );
  });
});
