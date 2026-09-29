import {
  DEFAULT_CONTEXT_WINDOW,
  INPUT_TOKEN_LIMIT_ENV_VAR,
  applyAgentInputTokenBudget,
  resolveAgentInputTokenBudget,
  resolveModelContextWindow,
} from "../src/agent/modelInputBudget";
import { getAvailableModels, getModelContextWindow } from "../src/components/ModelSelector";

const parseContextWindowLabel = (label: string): number => {
  const match = /^(\d+(?:\.\d+)?)(K|M)$/.exec(label);
  if (!match) {
    throw new Error(`Unexpected context window label: ${label}`);
  }
  const multiplier = match[2] === "M" ? 1_000_000 : 1_000;
  return Number(match[1]) * multiplier;
};

describe("resolveModelContextWindow", () => {
  it("matches the advertised context window for every selectable model", () => {
    for (const model of getAvailableModels()) {
      const expected = parseContextWindowLabel(getModelContextWindow(model.id));
      expect([model.id, resolveModelContextWindow(model.id)]).toEqual([
        model.id,
        expected,
      ]);
    }
  });

  it("resolves openrouter ids with or without the provider prefix", () => {
    expect(resolveModelContextWindow("openai/gpt-5.3-codex")).toBe(400_000);
    expect(resolveModelContextWindow("claude-sonnet-4-6-other")).toBe(1_000_000);
  });

  it("falls back to a conservative window for unknown models", () => {
    expect(resolveModelContextWindow("some/unreleased-model")).toBe(
      DEFAULT_CONTEXT_WINDOW,
    );
  });
});

describe("resolveAgentInputTokenBudget", () => {
  it("reserves headroom instead of spending the whole context window", () => {
    expect(resolveAgentInputTokenBudget("openrouter/openai/gpt-5.3-codex")).toBe(
      300_000,
    );
  });

  it("caps the reserve so large-context models stay usable", () => {
    expect(resolveAgentInputTokenBudget("gemini-3.5-flash")).toBe(872_000);
  });

  it("keeps the budget below the context window for every selectable model", () => {
    for (const model of getAvailableModels()) {
      const contextWindow = resolveModelContextWindow(model.id);
      const budget = resolveAgentInputTokenBudget(model.id);
      expect([model.id, budget < contextWindow]).toEqual([model.id, true]);
      expect([model.id, budget > 0]).toEqual([model.id, true]);
    }
  });
});

describe("applyAgentInputTokenBudget", () => {
  it("publishes the computed budget to the environment", () => {
    const env: NodeJS.ProcessEnv = {};
    const budget = applyAgentInputTokenBudget(
      "openrouter/openai/gpt-5.3-codex",
      env,
    );

    expect(budget).toBe(300_000);
    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBe("300000");
  });

  it("preserves an explicit operator override", () => {
    const env: NodeJS.ProcessEnv = { [INPUT_TOKEN_LIMIT_ENV_VAR]: "50000" };
    const budget = applyAgentInputTokenBudget(
      "openrouter/openai/gpt-5.3-codex",
      env,
    );

    expect(budget).toBe(50_000);
    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBe("50000");
  });

  it("ignores an unusable override value", () => {
    const env: NodeJS.ProcessEnv = { [INPUT_TOKEN_LIMIT_ENV_VAR]: "not-a-number" };
    applyAgentInputTokenBudget("openrouter/openai/gpt-5.3-codex", env);

    expect(env[INPUT_TOKEN_LIMIT_ENV_VAR]).toBe("300000");
  });
});
