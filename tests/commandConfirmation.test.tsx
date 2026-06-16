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

  it("renders Run, Try Again, and Skip actions", async () => {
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
    expect(text).toContain("Run");
    expect(text).toContain("Try Again");
    expect(text).toContain("Skip");
  });

  it("uses the same approve flow for Run and Try Again", async () => {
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

    const runButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Run",
    ) as HTMLButtonElement;

    const tryAgainButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Try Again",
    ) as HTMLButtonElement;

    expect(runButton).toBeTruthy();
    expect(tryAgainButton).toBeTruthy();

    await act(async () => {
      runButton.click();
    });

    await act(async () => {
      tryAgainButton.click();
    });

    expect(onApprove).toHaveBeenCalledTimes(2);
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
