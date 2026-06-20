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

// ChatMessage no longer imports eventBus directly — it uses diffEventBridge.
jest.mock("../src/library/diffEventBridge", () => ({
  __esModule: true,
  openDiffTab: jest.fn(),
  closeDiffTab: jest.fn(),
  clearAllDiffs: jest.fn(),
}));

// framer-motion and react-virtuoso are used by AgentTimeline (imported by ChatMessage)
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
import { openDiffTab } from "../src/library/diffEventBridge";

describe("ChatMessage diff auto-open", () => {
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

  it("emits OPEN_DIFF_TAB when applyDiff returns a successful diff", async () => {
    const openDiffTabSpy = openDiffTab as jest.Mock;

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "Applied patch",
          toolResults: [
            {
              name: "applyDiff",
              args: { filePath: "src/example.ts" },
              result: {
                success: true,
                filePath: "src/example.ts",
                oldContent: "const a = 1;\n",
                newContent: "const a = 2;\n",
                diff: "--- a/src/example.ts\n+++ b/src/example.ts\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n",
              },
            },
          ],
        }),
        container,
      );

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
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "Applied first patch",
          toolResults: [
            {
              name: "applyDiff",
              args: { filePath: "src/example.ts" },
              result: {
                success: true,
                filePath: "src/example.ts",
                oldContent: "const a = 1;\n",
                newContent: "const a = 2;\n",
                diff: "--- a/src/example.ts\n+++ b/src/example.ts\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n",
              },
            },
          ],
        }),
        container,
      );

      await Promise.resolve();
    });

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
          children: "Applied second patch",
          toolResults: [
            {
              name: "applyDiff",
              args: { filePath: "src/example.ts" },
              result: {
                success: true,
                filePath: "src/example.ts",
                oldContent: "const a = 2;\n",
                newContent: "const a = 3;\n",
                diff: "--- a/src/example.ts\n+++ b/src/example.ts\n@@ -1 +1 @@\n-const a = 2;\n+const a = 3;\n",
              },
            },
          ],
        }),
        container,
      );

      await Promise.resolve();
    });

    expect(openDiffTabSpy).toHaveBeenCalledTimes(3);
  });

  it("emits OPEN_DIFF_TAB when diff payload omits success flag", async () => {
    const openDiffTabSpy = openDiffTab as jest.Mock;

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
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
        }),
        container,
      );

      await Promise.resolve();
    });

    expect(openDiffTabSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: "src/example.ts",
      }),
    );
  });

  it("emits OPEN_DIFF_TAB for string-only edit_file results using args fallback", async () => {
    const openDiffTabSpy = openDiffTab as jest.Mock;

    await act(async () => {
      ReactDOM.render(
        React.createElement(ChatMessage, {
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
        }),
        container,
      );

      await Promise.resolve();
    });

    expect(openDiffTabSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: "README.md",
        originalContent: "old section\n",
        modifiedContent: "new section\n",
      }),
    );
  });
});
