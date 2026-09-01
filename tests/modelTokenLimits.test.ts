import {
  resolveModelInputTokenLimit,
  resolveModelSupportsVision,
} from "../api/helpers/modelTokenLimits";

describe("model input token limits", () => {
  it("uses an expanded budget for OpenRouter GPT-5.3 Codex tool calls", () => {
    expect(resolveModelInputTokenLimit("openrouter/openai/gpt-5.3-codex")).toBe(400_000);
    expect(resolveModelInputTokenLimit("openai/gpt-5.3-codex")).toBe(400_000);
  });

  it("uses explicit vision metadata for selectable OpenRouter models", () => {
    expect(resolveModelSupportsVision("openrouter/z-ai/glm-5.3-flash")).toBe(true);
    expect(resolveModelSupportsVision("openrouter/moonshotai/kimi-k3")).toBe(true);
    expect(resolveModelSupportsVision("openrouter/deepseek/deepseek-v4-flash")).toBe(false);
  });

  it("defaults local runtimes to text-only unless explicitly classified", () => {
    expect(resolveModelSupportsVision("ollama/llama3.2")).toBe(false);
    expect(resolveModelSupportsVision("local/my-model")).toBe(false);
  });
});
