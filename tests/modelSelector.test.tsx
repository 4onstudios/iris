/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../src/styles/ModelSelector.css", () => ({}), { virtual: true });

import ModelSelector from "../src/components/ModelSelector";

describe("ModelSelector", () => {
  let container: HTMLDivElement;
  let scrollIntoViewMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    scrollIntoViewMock = jest.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoViewMock,
    });
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it("filters models without clearing the typed search query", async () => {
    const onModelChange = jest.fn();

    await act(async () => {
      ReactDOM.render(
        <ModelSelector
          selectedModel="gpt-5.3-codex"
          onModelChange={onModelChange}
          compact
        />,
        container,
      );
    });

    const trigger = container.querySelector(".model-selector-button") as HTMLButtonElement;

    await act(async () => {
      Simulate.click(trigger);
      jest.runOnlyPendingTimers();
    });

    const searchInput = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;
    expect(searchInput).not.toBeNull();

    await act(async () => {
      searchInput.value = "deepseek";
      Simulate.change(searchInput);
    });

    expect(searchInput.value).toBe("deepseek");
    expect(container.textContent).toContain("DeepSeek Chat (via OpenRouter)");
    expect(container.textContent).not.toContain("GPT-5.4");
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it("opens from the top instead of jumping to the selected model", async () => {
    const onModelChange = jest.fn();

    await act(async () => {
      ReactDOM.render(
        <ModelSelector
          selectedModel="claude-sonnet-4-6"
          onModelChange={onModelChange}
          compact
        />,
        container,
      );
    });

    const trigger = container.querySelector(".model-selector-button") as HTMLButtonElement;

    await act(async () => {
      Simulate.click(trigger);
      jest.runOnlyPendingTimers();
    });

    const scrollContainer = container.querySelector(
      ".model-selector-dropdown-scroll",
    ) as HTMLDivElement;

    expect(scrollContainer).not.toBeNull();
    expect(scrollContainer.scrollTop).toBe(0);
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    scrollContainer.scrollTop = 180;

    await act(async () => {
      Simulate.click(trigger);
    });

    await act(async () => {
      Simulate.click(trigger);
      jest.runOnlyPendingTimers();
    });

    const reopenedScrollContainer = container.querySelector(
      ".model-selector-dropdown-scroll",
    ) as HTMLDivElement;

    expect(reopenedScrollContainer.scrollTop).toBe(0);
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
  });

  it("supports keyboard navigation and Enter selection from the search input", async () => {
    const onModelChange = jest.fn();

    await act(async () => {
      ReactDOM.render(
        <ModelSelector
          selectedModel="gpt-5.3-codex"
          onModelChange={onModelChange}
          compact
        />,
        container,
      );
    });

    const trigger = container.querySelector(".model-selector-button") as HTMLButtonElement;

    await act(async () => {
      Simulate.click(trigger);
      jest.runOnlyPendingTimers();
    });

    const searchInput = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;

    await act(async () => {
      Simulate.keyDown(searchInput, { key: "ArrowDown" });
    });

    const activeOption = container.querySelector(
      ".model-selector-option.active .model-option-name",
    );
    expect(activeOption?.textContent).toBe("MiniMax M3 (via OpenRouter)");

    await act(async () => {
      Simulate.keyDown(searchInput, { key: "Enter" });
    });

    expect(onModelChange).toHaveBeenCalledWith(
      "openrouter/minimax/minimax-m3",
    );
  });

  it("shows and selects Kimi K3 via OpenRouter", async () => {
    const onModelChange = jest.fn();

    await act(async () => {
      ReactDOM.render(
        <ModelSelector
          selectedModel="gpt-5.3-codex"
          onModelChange={onModelChange}
          compact
        />,
        container,
      );
    });

    const trigger = container.querySelector(".model-selector-button") as HTMLButtonElement;

    await act(async () => {
      Simulate.click(trigger);
      jest.runOnlyPendingTimers();
    });

    const searchInput = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;

    await act(async () => {
      searchInput.value = "kimi k3";
      Simulate.change(searchInput);
    });

    const kimiK3Option = Array.from(
      container.querySelectorAll<HTMLElement>(".model-selector-option"),
    ).find((el) => el.textContent?.includes("Kimi K3 (via OpenRouter)"));

    expect(kimiK3Option).not.toBeNull();

    await act(async () => {
      Simulate.click(kimiK3Option!);
    });

    expect(onModelChange).toHaveBeenCalledWith("openrouter/moonshotai/kimi-k3");
  });

  it("clears search on first Escape and closes on second Escape", async () => {
    const onModelChange = jest.fn();

    await act(async () => {
      ReactDOM.render(
        <ModelSelector
          selectedModel="gpt-5.3-codex"
          onModelChange={onModelChange}
          compact
        />,
        container,
      );
    });

    const trigger = container.querySelector(".model-selector-button") as HTMLButtonElement;

    await act(async () => {
      Simulate.click(trigger);
      jest.runOnlyPendingTimers();
    });

    const searchInput = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;

    await act(async () => {
      searchInput.value = "deepseek";
      Simulate.change(searchInput);
    });

    expect(searchInput.value).toBe("deepseek");

    await act(async () => {
      Simulate.keyDown(searchInput, { key: "Escape" });
    });

    const searchInputAfterFirstEscape = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;

    expect(searchInputAfterFirstEscape).not.toBeNull();
    expect(searchInputAfterFirstEscape.value).toBe("");

    await act(async () => {
      Simulate.keyDown(searchInputAfterFirstEscape, { key: "Escape" });
      jest.runOnlyPendingTimers();
    });

    expect(container.querySelector(".model-selector-dropdown")).toBeNull();
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it("shows HuggingFace models when searching 'huggingface'", async () => {
    const onModelChange = jest.fn();

    await act(async () => {
      ReactDOM.render(
        <ModelSelector
          selectedModel="gpt-5.3-codex"
          onModelChange={onModelChange}
          compact
        />,
        container,
      );
    });

    const trigger = container.querySelector(".model-selector-button") as HTMLButtonElement;

    await act(async () => {
      Simulate.click(trigger);
      jest.runOnlyPendingTimers();
    });

    const searchInput = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;
    expect(searchInput).not.toBeNull();

    await act(async () => {
      searchInput.value = "huggingface";
      Simulate.change(searchInput);
    });

    expect(container.textContent).toContain("Kimi K2.7 Code (via HuggingFace)");
    expect(container.textContent).toContain("Llama 4 Maverick (via HuggingFace)");
    expect(container.textContent).toContain("Qwen3 235B (via HuggingFace)");
    expect(container.textContent).not.toContain("GPT-5.4");
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it("selects a HuggingFace model and fires the correct model id", async () => {
    const onModelChange = jest.fn();

    await act(async () => {
      ReactDOM.render(
        <ModelSelector
          selectedModel="gpt-5.3-codex"
          onModelChange={onModelChange}
          compact
        />,
        container,
      );
    });

    const trigger = container.querySelector(".model-selector-button") as HTMLButtonElement;

    await act(async () => {
      Simulate.click(trigger);
      jest.runOnlyPendingTimers();
    });

    const searchInput = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;

    await act(async () => {
      searchInput.value = "kimi";
      Simulate.change(searchInput);
    });

    const kimiOption = Array.from(
      container.querySelectorAll<HTMLElement>(".model-selector-option"),
    ).find((el) => el.textContent?.includes("Kimi K2.7 Code"));

    expect(kimiOption).not.toBeNull();

    await act(async () => {
      Simulate.click(kimiOption!);
    });

    expect(onModelChange).toHaveBeenCalledWith(
      "huggingface/moonshotai/Kimi-K2.7-Code:fastest",
    );
  });
});