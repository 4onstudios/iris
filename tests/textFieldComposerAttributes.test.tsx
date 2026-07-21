/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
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

describe("TextField composer attributes", () => {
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

  it("disables spellcheck, autocorrect, and auto-capitalization", async () => {
    const onSubmit = jest.fn();

    await act(async () => {
      renderTextField(container, {
        placeholder: "Type",
        submitLabel: "Send",
        onSubmit,
      });
    });

    const textarea = container.querySelector("textarea");
    expect(textarea).not.toBeNull();
    expect(textarea!.getAttribute("spellcheck")).toBe("false");
    expect(textarea!.getAttribute("autocorrect")).toBe("off");
    expect(textarea!.getAttribute("autocapitalize")).toBe("none");
    expect(textarea!.getAttribute("data-gramm")).toBe("false");
  });
});
