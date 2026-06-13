/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, jest, it } from "@jest/globals";

import { convertClipboardPasteToMarkdown } from "../src/containers/utils/pasteMarkdown";

jest.mock("../src/components/Button", () => ({
  __esModule: true,
  default: ({ children, onClick, isDisabled }: { children?: React.ReactNode; onClick?: () => void; isDisabled?: boolean }) => (
    <button disabled={isDisabled} onClick={onClick}>
      {children}
    </button>
  ),
}));

jest.mock("../src/styles/InputField.css", () => ({}), { virtual: true });

import TextField from "../src/containers/TextField";

describe("TextField paste handling", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.clearAllMocks();
  });

  it("inserts transformed paste text into the textarea", async () => {
    const onSubmit = jest.fn();
    const onPasteMarkdown = jest.fn((event: React.ClipboardEvent<HTMLTextAreaElement>) =>
      convertClipboardPasteToMarkdown(
        event.clipboardData?.getData("text/html") || undefined,
        event.clipboardData?.getData("text/plain") || undefined,
      ),
    );

    await act(async () => {
      ReactDOM.render(
        <TextField
          placeholder="Paste here"
          submitLabel="Send"
          onSubmit={onSubmit}
          onPasteMarkdown={onPasteMarkdown}
        />,
        container,
      );
    });

    const textarea = container.querySelector("textarea");
    expect(textarea).not.toBeNull();

    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: {
        getData: (type: string) => (type === "text/html" ? "<pre><code>console.log('hi');</code></pre>" : "console.log('hi');"),
        items: [],
      },
    });

    await act(async () => {
      textarea!.dispatchEvent(pasteEvent);
    });

    expect(onPasteMarkdown).toHaveBeenCalledTimes(1);
    expect((textarea as HTMLTextAreaElement).value).toBe("~~~\nconsole.log('hi');\n~~~");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("supports controlled value updates", async () => {
    const onSubmit = jest.fn();
    const onValueChange = jest.fn();

    await act(async () => {
      ReactDOM.render(
        <TextField
          placeholder="Type"
          submitLabel="Send"
          onSubmit={onSubmit}
          value="/he"
          onValueChange={onValueChange}
        />,
        container,
      );
    });

    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea.value).toBe("/he");

    await act(async () => {
      Simulate.change(textarea, { target: { value: "/help" } as any });
    });

    expect(onValueChange).toHaveBeenCalledWith("/help");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("lets parent intercept Enter key before submit", async () => {
    const onSubmit = jest.fn();
    const onKeyDown = jest.fn((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        return true;
      }
      return false;
    });

    await act(async () => {
      ReactDOM.render(
        <TextField
          placeholder="Type"
          submitLabel="Send"
          onSubmit={onSubmit}
          onKeyDown={onKeyDown}
        />,
        container,
      );
    });

    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;

    await act(async () => {
      Simulate.change(textarea, { target: { value: "/he" } as any });
    });

    await act(async () => {
      Simulate.keyDown(textarea, { key: "Enter" });
    });

    expect(onKeyDown).toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
