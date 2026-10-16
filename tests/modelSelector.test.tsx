/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../src/styles/ModelSelector.css", () => ({}), { virtual: true });

import ModelSelector from "../src/components/ModelSelector";

const liveProgrammingRankings = [
  ["z-ai/glm-5.3-flash-20260826", 500],
  ["deepseek/deepseek-v4.1-flash-20260910", 400],
  ["xiaomi/mimo-v2.6-flash-20260921", 300],
  ["openai/gpt-6-luna-20260922", 200],
  ["deepseek/deepseek-v4-flash-20260731", 100],
] as const;

const modelNames: Record<string, string> = {
  "z-ai/glm-5.3-flash": "Z.ai: GLM 5.3 Flash",
  "deepseek/deepseek-v4.1-flash": "DeepSeek: DeepSeek V4.1 Flash",
  "xiaomi/mimo-v2.6-flash": "Xiaomi: MiMo V2.6 Flash",
  "openai/gpt-6-luna": "OpenAI: GPT-6 Luna",
  "deepseek/deepseek-v4-flash": "DeepSeek: DeepSeek V4 Flash",
};

const jsonResponse = (data: unknown): Response =>
  ({
    ok: true,
    status: 200,
    json: async () => ({ data }),
  }) as Response;

const flushPromises = async () => {
  for (let i = 0; i < 15; i += 1) {
    await Promise.resolve();
  }
};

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
    jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/rankings/programming-language")) {
        return jsonResponse([
          {
            x: "2026-10-15",
            ys: {
              Others: 1_000,
              ...Object.fromEntries(liveProgrammingRankings),
            },
          },
        ]);
      }

      const rawModelId = url.pathname
        .replace(/^\/api\/v1\/models\//, "")
        .replace(/\/endpoints$/, "")
        .split("/")
        .map(decodeURIComponent)
        .join("/");
      const modelId = rawModelId.replace(/-\d{8}(?=:|$)/, "");
      return jsonResponse({
        id: modelId,
        name: modelNames[modelId] ?? modelId,
        architecture: { input_modalities: ["text", "image"] },
        endpoints: [
          { context_length: 1_000_000, supported_parameters: ["tools"] },
        ],
      });
    });
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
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
      await flushPromises();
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
      await flushPromises();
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
      await flushPromises();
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
      await flushPromises();
    });

    const optionNames = Array.from(
      container.querySelectorAll(".model-selector-option .model-option-name"),
    ).map((option) => option.textContent);

    expect(optionNames.slice(0, 5)).toEqual([
      "GLM 5.3 Flash (via OpenRouter)",
      "DeepSeek V4.1 Flash (via OpenRouter)",
      "MiMo V2.6 Flash (via OpenRouter)",
      "GPT-6 Luna (via OpenRouter)",
      "DeepSeek V4 Flash (via OpenRouter)",
    ]);
    expect(container.textContent).toContain("Top Programming (OpenRouter)");

    const searchInput = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;

    await act(async () => {
      Simulate.keyDown(searchInput, { key: "ArrowDown" });
    });

    const activeOption = container.querySelector(
      ".model-selector-option.active .model-option-name",
    );
    expect(activeOption?.textContent).toBe("DeepSeek V4.1 Flash (via OpenRouter)");

    await act(async () => {
      Simulate.keyDown(searchInput, { key: "Enter" });
    });

    expect(onModelChange).toHaveBeenCalledWith(
      "openrouter/deepseek/deepseek-v4.1-flash",
    );
  });

  it("keeps the curated programming models available when OpenRouter is offline", async () => {
    jest
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("OpenRouter is unavailable"));
    const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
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
      await flushPromises();
    });

    const optionNames = Array.from(
      container.querySelectorAll(".model-selector-option .model-option-name"),
    ).map((option) => option.textContent);

    expect(optionNames.slice(0, 5)).toEqual([
      "Step 5 Preview (via OpenRouter)",
      "DeepSeek V4.1 Flash (via OpenRouter)",
      "MiMo V2.6 Flash (via OpenRouter)",
      "Nemotron 3 Ultra (free, via OpenRouter)",
      "GLM-5.3 Flash (via OpenRouter)",
    ]);
    expect(warning).toHaveBeenCalledWith(
      "Failed to refresh OpenRouter programming rankings:",
      expect.any(Error),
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
      await flushPromises();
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
    expect(kimiK3Option?.querySelector(".model-option-vision-badge")).not.toBeNull();
    expect(kimiK3Option?.getAttribute("aria-label")).toContain("supports image input");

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
      await flushPromises();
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

  it("shows DeepSeek models when searching 'deepseek'", async () => {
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
      await flushPromises();
    });

    const searchInput = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;
    expect(searchInput).not.toBeNull();

    await act(async () => {
      searchInput.value = "deepseek";
      Simulate.change(searchInput);
    });

    expect(container.textContent).toContain("DeepSeek Chat (via OpenRouter)");
    expect(container.textContent).toContain("DeepSeek V4 Flash (via OpenRouter)");
    expect(container.textContent).not.toContain("Claude Haiku");
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it("selects a non-top OpenRouter model and fires the correct model id", async () => {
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
      await flushPromises();
    });

    const searchInput = container.querySelector(
      ".model-selector-search-input",
    ) as HTMLInputElement;

    await act(async () => {
      searchInput.value = "deepseek chat";
      Simulate.change(searchInput);
    });

    const deepseekOption = Array.from(
      container.querySelectorAll<HTMLElement>(".model-selector-option"),
    ).find((el) => el.textContent?.includes("DeepSeek Chat (via OpenRouter)"));

    expect(deepseekOption).not.toBeNull();

    await act(async () => {
      Simulate.click(deepseekOption!);
    });

    expect(onModelChange).toHaveBeenCalledWith(
      "openrouter/deepseek/deepseek-chat",
    );
  });
});