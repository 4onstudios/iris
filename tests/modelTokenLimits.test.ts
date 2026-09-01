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

  it("keeps direct OpenAI vision models multimodal under fail-closed metadata", () => {
    expect(resolveModelSupportsVision("gpt-4o")).toBe(true);
    expect(resolveModelSupportsVision("gpt-4o-mini")).toBe(true);
  });

  it("normalizes routed provider aliases before checking vision metadata", () => {
    expect(resolveModelSupportsVision("openai/gpt-5.3-codex")).toBe(true);
    expect(resolveModelSupportsVision("openai/gpt-5.3-codex-other")).toBe(true);
    expect(resolveModelSupportsVision("google/gemini-2.5-pro")).toBe(true);
    expect(resolveModelSupportsVision("claude-sonnet-4-6-other")).toBe(true);
    expect(resolveModelSupportsVision("anthropic/claude-sonnet-4-6")).toBe(true);
  });

  it("normalizes raw OpenRouter slugs before checking vision metadata", () => {
    expect(resolveModelSupportsVision("openrouter/google/gemini-2.5-pro-other")).toBe(true);
    expect(resolveModelSupportsVision("z-ai/glm-5.3-flash")).toBe(true);
    expect(resolveModelSupportsVision("moonshotai/kimi-k3")).toBe(true);
    expect(resolveModelSupportsVision("deepseek/deepseek-v4-flash")).toBe(false);
  });

  it("fails closed for unclassified text-only or unknown model IDs", () => {
    expect(resolveModelSupportsVision("openrouter/openai/gpt-oss-20b:free")).toBe(false);
    expect(resolveModelSupportsVision("openrouter/example/new-text-only-model")).toBe(false);
    expect(resolveModelSupportsVision("ollama/llama3.2")).toBe(false);
    expect(resolveModelSupportsVision("local/my-model")).toBe(false);
  });
});
