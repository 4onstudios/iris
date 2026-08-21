import { resolveModelInputTokenLimit } from "../api/helpers/modelTokenLimits";

describe("model input token limits", () => {
  it("uses a conservative budget for OpenRouter GPT-5.3 Codex tool calls", () => {
    expect(resolveModelInputTokenLimit("openrouter/openai/gpt-5.3-codex")).toBe(64_000);
    expect(resolveModelInputTokenLimit("openai/gpt-5.3-codex")).toBe(64_000);
  });
});
