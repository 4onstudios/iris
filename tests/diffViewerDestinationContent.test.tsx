/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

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

import DiffViewer from "../src/components/DiffViewer";

describe("DiffViewer destination content", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    mockDiffEditorSpy.mockClear();
    mockMonacoEditorSpy.mockClear();
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.restoreAllMocks();
  });

  it("passes the full destination file content to Monaco instead of the snippet payload", async () => {
    const fullDestination =
      "# Title\n\nA lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.\n\nMore docs here.\n";

    await act(async () => {
      ReactDOM.render(
        React.createElement(DiffViewer, {
          filePath: "README.md",
          originalContent:
            "A lightweight **Redis-backed task scheduler** written in Rust.",
          modifiedContent:
            "A lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.",
          defaultContent: fullDestination,
          hunks: [],
          readOnly: true,
        }),
        container,
      );
    });

    expect(mockDiffEditorSpy).toHaveBeenCalledTimes(1);
    expect(mockDiffEditorSpy.mock.calls[0][0]).toMatchObject({
      original: "A lightweight **Redis-backed task scheduler** written in Rust.",
      modified: fullDestination,
    });
  });

  it("passes the full destination file content to file mode as well", async () => {
    const fullDestination =
      "# Title\n\nA lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.\n\nMore docs here.\n";

    await act(async () => {
      ReactDOM.render(
        React.createElement(DiffViewer, {
          filePath: "README.md",
          originalContent:
            "A lightweight **Redis-backed task scheduler** written in Rust.",
          modifiedContent:
            "A lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.",
          defaultContent: fullDestination,
          hunks: [],
          readOnly: true,
        }),
        container,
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
      value: fullDestination,
    });
  });
});