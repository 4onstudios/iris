/**
 * @jest-environment jsdom
 */

import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";

jest.mock("../src/styles/RegexSearchResults.css", () => ({}), { virtual: true });
jest.mock("../src/styles/ChatMessage.css", () => ({}), { virtual: true });
jest.mock("../src/styles/CodeReference.css", () => ({}), { virtual: true });

jest.mock("../src/contexts/ThemeContext", () => ({
  __esModule: true,
  useTheme: () => ({ mode: "dark" }),
}));

jest.mock("../src/components/icons", () => ({
  __esModule: true,
  Edit: () => null,
  CheckMark: () => null,
}));

const mockDiffEditorSpy = jest.fn();
const mockMonacoEditorSpy = jest.fn();

jest.mock("@monaco-editor/react", () => ({
  __esModule: true,
  default: (props: unknown) => {
    mockMonacoEditorSpy(props);
    return null;
  },
  DiffEditor: (props: unknown) => {
    mockDiffEditorSpy(props);
    return null;
  },
  useMonaco: () => null,
}));

import DiffEditor from "../src/components/DiffEditor";

describe("DiffEditor destination content", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockDiffEditorSpy.mockClear();
    mockMonacoEditorSpy.mockClear();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    jest.restoreAllMocks();
  });

  it("passes the full destination file content to Monaco instead of the snippet payload", async () => {
    const fullDestination =
      "# Title\n\nA lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.\n\nMore docs here.\n";

    await act(async () => {
      root.render(
        React.createElement(DiffEditor, {
          filePath: "README.md",
          originalContent:
            "A lightweight **Redis-backed task scheduler** written in Rust.",
          modifiedContent:
            "A lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.",
          defaultContent: fullDestination,
          hunks: [],
          readOnly: true,
        }),
      );
    });

    expect(mockDiffEditorSpy).toHaveBeenCalledTimes(1);
    expect(mockDiffEditorSpy.mock.calls[0][0]).toMatchObject({
      original: "A lightweight **Redis-backed task scheduler** written in Rust.",
      modified: "A lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.",
    });
  });

  it("passes the full destination file content to file mode as well", async () => {
    const fullDestination =
      "# Title\n\nA lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.\n\nMore docs here.\n";

    await act(async () => {
      root.render(
        React.createElement(DiffEditor, {
          filePath: "README.md",
          originalContent:
            "A lightweight **Redis-backed task scheduler** written in Rust.",
          modifiedContent:
            "A lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.",
          defaultContent: fullDestination,
          hunks: [],
          readOnly: true,
          onAcceptAll: () => {},
        }),
      );
    });

    const fileViewButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.getAttribute("title") === "File View",
    ) as HTMLButtonElement | undefined;

    expect(fileViewButton).toBeDefined();

    await act(async () => {
      fileViewButton?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });

    expect(mockMonacoEditorSpy).toHaveBeenCalled();
    expect(mockMonacoEditorSpy.mock.calls.at(-1)?.[0]).toMatchObject({
      value: "A lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.",
    });
  });

  it("calls onAcceptAll when Accept All is clicked", async () => {
    const onAcceptAll = jest.fn();

    await act(async () => {
      root.render(
        React.createElement(DiffEditor, {
          filePath: "src/example.ts",
          originalContent: "const a = 1;\n",
          modifiedContent: "const a = 2;\n",
          hunks: [
            {
              id: "src/example.ts:0:1:1",
              sessionVersion: 1,
              header: "@@ -1,1 +1,1 @@",
              oldStart: 1,
              oldLines: 1,
              newStart: 1,
              newLines: 1,
              linesAdded: 1,
              linesRemoved: 1,
              preview: "const a = 2;",
              lines: [],
              originalRangeStart: 1,
              originalRangeLines: 1,
              modifiedRangeStart: 1,
              modifiedRangeLines: 1,
            },
          ],
          readOnly: false,
          onAcceptAll,
        }),
      );
    });

    const acceptAllButton = Array.from(container.querySelectorAll("button")).find(
      (button) => (button.getAttribute("title") || "").startsWith("Accept All Changes"),
    ) as HTMLButtonElement | undefined;

    expect(acceptAllButton).toBeDefined();

    await act(async () => {
      acceptAllButton?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });

    expect(onAcceptAll).toHaveBeenCalledTimes(1);
  });

  it("supports mixed per-hunk accept/undo across multiple changes", async () => {
    const actionLog: Array<{
      action: "accept" | "reject";
      hunkId: string;
      sessionVersion: number;
    }> = [];

    const hunks = [
      {
        id: "src/example.ts:0:1:1",
        sessionVersion: 7,
        header: "@@ -1,1 +1,1 @@",
        oldStart: 1,
        oldLines: 1,
        newStart: 1,
        newLines: 1,
        linesAdded: 1,
        linesRemoved: 1,
        preview: "const a = 2;",
        lines: [],
        originalRangeStart: 1,
        originalRangeLines: 1,
        modifiedRangeStart: 1,
        modifiedRangeLines: 1,
      },
      {
        id: "src/example.ts:1:5:5",
        sessionVersion: 7,
        header: "@@ -5,1 +5,1 @@",
        oldStart: 5,
        oldLines: 1,
        newStart: 5,
        newLines: 1,
        linesAdded: 1,
        linesRemoved: 1,
        preview: "const b = 2;",
        lines: [],
        originalRangeStart: 5,
        originalRangeLines: 1,
        modifiedRangeStart: 5,
        modifiedRangeLines: 1,
      },
      {
        id: "src/example.ts:2:9:9",
        sessionVersion: 7,
        header: "@@ -9,1 +9,1 @@",
        oldStart: 9,
        oldLines: 1,
        newStart: 9,
        newLines: 1,
        linesAdded: 1,
        linesRemoved: 1,
        preview: "const c = 2;",
        lines: [],
        originalRangeStart: 9,
        originalRangeLines: 1,
        modifiedRangeStart: 9,
        modifiedRangeLines: 1,
      },
    ];

    const Harness = () => {
      const [activeId, setActiveId] = React.useState<string | undefined>(hunks[0].id);
      return React.createElement(DiffEditor, {
        filePath: "src/example.ts",
        originalContent: "const a = 1;\nconst b = 1;\nconst c = 1;\n",
        modifiedContent: "const a = 2;\nconst b = 2;\nconst c = 2;\n",
        hunks,
        activeHunkId: activeId,
        onSelectHunk: (id: string) => setActiveId(id),
        onAcceptHunk: (hunkId: string, sessionVersion: number) => {
          actionLog.push({ action: "accept", hunkId, sessionVersion });
        },
        onRejectHunk: (hunkId: string, sessionVersion: number) => {
          actionLog.push({ action: "reject", hunkId, sessionVersion });
        },
        readOnly: false,
      });
    };

    await act(async () => {
      root.render(React.createElement(Harness));
    });

    const findButtonByTitle = (title: string) =>
      Array.from(container.querySelectorAll("button")).find(
        (button) => button.getAttribute("title") === title,
      ) as HTMLButtonElement | undefined;

    const nextButton = findButtonByTitle("Next Change (F7)");
    const keepButton = findButtonByTitle("Accept Current Change (Cmd/Ctrl+Y)");
    const undoButton = findButtonByTitle("Discard Current Change (Cmd/Ctrl+N)");

    expect(nextButton).toBeDefined();
    expect(keepButton).toBeDefined();
    expect(undoButton).toBeDefined();

    // 1) Accept first hunk (default active)
    await act(async () => {
      keepButton?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });

    // 2) Move to second hunk and undo it
    await act(async () => {
      nextButton?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });
    await act(async () => {
      undoButton?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });

    // 3) Move to third hunk and accept it
    await act(async () => {
      nextButton?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });
    await act(async () => {
      keepButton?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });

    expect(actionLog).toEqual([
      { action: "accept", hunkId: hunks[0].id, sessionVersion: 7 },
      { action: "reject", hunkId: hunks[1].id, sessionVersion: 7 },
      { action: "accept", hunkId: hunks[2].id, sessionVersion: 7 },
    ]);
  });
});
