/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

jest.mock("../src/styles/CommandConfirmation.css", () => ({}), { virtual: true });

jest.mock("../src/components/icons", () => ({
  __esModule: true,
  Warning: () => null,
  CheckMark: () => null,
  Close: () => null,
}));

jest.mock("../src/library/iconSizes", () => ({
  __esModule: true,
  ICON_SIZE: {
    section: 16,
  },
}));

import { CommandConfirmationMessage } from "../src/components/CommandConfirmation";

describe("CommandConfirmationMessage", () => {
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

  it("renders Allow and Skip actions for command mode", async () => {
    await act(async () => {
      ReactDOM.render(
        <CommandConfirmationMessage
          command="echo hello"
          onApprove={async () => undefined}
          onSkip={async () => undefined}
        />,
        container,
      );
    });

    const text = container.textContent || "";
    expect(text).toContain("Allow");
    expect(text).toContain("Skip");
  });

  it("calls onApprove when Allow is clicked", async () => {
    const onApprove = jest.fn(async () => undefined);

    await act(async () => {
      ReactDOM.render(
        <CommandConfirmationMessage
          command="echo hello"
          onApprove={onApprove}
          onSkip={async () => undefined}
        />,
        container,
      );
    });

    const allowButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Allow",
    ) as HTMLButtonElement;

    expect(allowButton).toBeTruthy();

    await act(async () => {
      allowButton.click();
    });

    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it("renders Run and Skip in question mode", async () => {
    await act(async () => {
      ReactDOM.render(
        <CommandConfirmationMessage
          command="Which file should I use?"
          onApprove={async () => undefined}
          onSkip={async () => undefined}
          mode="question"
        />,
        container,
      );
    });

    const text = container.textContent || "";
    expect(text).toContain("Run");
    expect(text).toContain("Skip");
    expect(text).not.toContain("Allow");
  });

  it("calls onSkip when Skip is clicked", async () => {
    const onSkip = jest.fn(async () => undefined);

    await act(async () => {
      ReactDOM.render(
        <CommandConfirmationMessage
          command="echo hello"
          onApprove={async () => undefined}
          onSkip={onSkip}
        />,
        container,
      );
    });

    const skipButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Skip",
    ) as HTMLButtonElement;

    expect(skipButton).toBeTruthy();

    await act(async () => {
      skipButton.click();
    });

    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});
