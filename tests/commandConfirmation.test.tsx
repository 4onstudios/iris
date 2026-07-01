/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

jest.mock("../src/styles/CommandConfirmation.css", () => ({}), { virtual: true });

jest.mock("../src/components/icons", () => ({
  __esModule: true,
  CheckMark: () => null,
  ChevronRight: () => null,
  CircleOutline: () => null,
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
          description="Runs echo hello in the terminal."
          pendingCount={1}
          onApprove={async () => undefined}
          onSkip={async () => undefined}
          onAlwaysAllow={async () => undefined}
        />,
        container,
      );
    });

    const text = container.textContent || "";
    expect(text).toContain("Run terminal command?");
    expect(text).toContain("Runs echo hello in the terminal.");
    expect(text).toContain("Allow");
    expect(text).toContain("Skip");
  });

  it("renders the queue label only when multiple confirmations are pending", async () => {
    await act(async () => {
      ReactDOM.render(
        <CommandConfirmationMessage
          command="echo hello"
          pendingCount={2}
          onApprove={async () => undefined}
          onSkip={async () => undefined}
        />,
        container,
      );
    });

    expect(container.textContent || "").toContain("2 confirmations pending");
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

  it("focuses the confirmation container instead of the Allow button on mount", async () => {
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

    const confirmationRoot = container.querySelector(
      ".command-confirmation",
    ) as HTMLDivElement;
    const allowButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Allow",
    ) as HTMLButtonElement;

    expect(confirmationRoot).toBeTruthy();
    expect(allowButton).toBeTruthy();
    expect(document.activeElement).toBe(confirmationRoot);
    expect(document.activeElement).not.toBe(allowButton);
  });

  it("supports the Cmd/Ctrl+Enter shortcut from the focused container", async () => {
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

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          ctrlKey: true,
          bubbles: true,
        }),
      );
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

  it("calls onAlwaysAllow when the allow menu action is clicked", async () => {
    const onAlwaysAllow = jest.fn(async () => undefined);

    await act(async () => {
      ReactDOM.render(
        <CommandConfirmationMessage
          command="git status -sb"
          onApprove={async () => undefined}
          onSkip={async () => undefined}
          onAlwaysAllow={onAlwaysAllow}
        />,
        container,
      );
    });

    const menuButtons = Array.from(container.querySelectorAll("button")).filter(
      (button) => button.getAttribute("aria-label") === "More allow options",
    );
    const menuButton = menuButtons[0] as HTMLButtonElement;

    expect(menuButton).toBeTruthy();

    await act(async () => {
      menuButton.click();
    });

    const alwaysAllowButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Always Allow",
    ) as HTMLButtonElement;

    expect(alwaysAllowButton).toBeTruthy();

    await act(async () => {
      alwaysAllowButton.click();
    });

    expect(onAlwaysAllow).toHaveBeenCalledTimes(1);
  });

  it("calls onSkip when the dismiss button is clicked", async () => {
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

    const dismissButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.getAttribute("aria-label") === "Skip this command",
    ) as HTMLButtonElement;

    expect(dismissButton).toBeTruthy();

    await act(async () => {
      dismissButton.click();
    });

    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});
