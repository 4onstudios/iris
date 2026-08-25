import { resolveModelInputTokenLimit } from "../api/helpers/modelTokenLimits";

describe("model input token limits", () => {
  it("uses an expanded budget for OpenRouter GPT-5.3 Codex tool calls", () => {
    expect(resolveModelInputTokenLimit("openrouter/openai/gpt-5.3-codex")).toBe(400_000);
    expect(resolveModelInputTokenLimit("openai/gpt-5.3-codex")).toBe(400_000);
  });
});
