/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, jest, it } from "@jest/globals";
import {
  AuiProvider,
  ExternalThread,
  ThreadPrimitive,
  useAui,
} from "@assistant-ui/react";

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

const AssistantUiTestHarness = ({ children }: { children: React.ReactNode }) => {
  const aui = useAui({
    thread: ExternalThread({
      messages: [],
      isRunning: false,
      isSendDisabled: false,
    }),
  });

  return (
    <AuiProvider value={aui}>
      <ThreadPrimitive.ViewportProvider>{children}</ThreadPrimitive.ViewportProvider>
    </AuiProvider>
  );
};

const renderTextField = (
  container: HTMLDivElement,
  props: React.ComponentProps<typeof TextField>,
) => {
  ReactDOM.render(
    <AssistantUiTestHarness>
      <TextField {...props} />
    </AssistantUiTestHarness>,
    container,
  );
};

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

  it("does not submit on paste events", async () => {
    const onSubmit = jest.fn();

    await act(async () => {
      renderTextField(container, {
        placeholder: "Paste here",
        submitLabel: "Send",
        onSubmit,
      });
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

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("supports controlled value updates", async () => {
    const onSubmit = jest.fn();
    const onValueChange = jest.fn();

    await act(async () => {
      renderTextField(container, {
        placeholder: "Type",
        submitLabel: "Send",
        onSubmit,
        value: "/he",
        onValueChange,
      });
    });

    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();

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
      renderTextField(container, {
        placeholder: "Type",
        submitLabel: "Send",
        onSubmit,
        onKeyDown,
      });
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
