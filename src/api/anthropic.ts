import { responseHandler, type ChatResponseMessage } from "./utils";

type ProviderResponse = {
  status: "success" | "error";
  data: ChatResponseMessage;
};

type AnthropicMessageResponse = {
  content?: Array<{
    text?: string;
  }>;
};

type AnthropicErrorResponse = {
  error?: {
    message?: string;
  };
};

const apiKey = process.env.ANTHROPIC_API_KEY;

// Code editing function using Claude (similar to codeEditOpenAI)
export const codeEditClaude = async (
  input: string,
  instruction: string,
  dev = false,
  model = "claude-3-5-sonnet-20241022"
): Promise<ProviderResponse> => {
  const endpoint = dev
    ? "http://localhost:8003/v1/messages"
    : "https://api.anthropic.com/v1/messages";

  // Format as edit instruction for Claude
  const editPrompt = `You are a code editor. Edit the following code according to the instruction.

Instruction: ${instruction}

Code to edit:
\`\`\`
${input}
\`\`\`

Return ONLY the edited code without explanations, markdown formatting, or code blocks.`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { "x-api-key": apiKey } : {}),
        "anthropic-version": "2023-06-01",
      } as HeadersInit,
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: editPrompt,
          },
        ],
      }),
    });

    if (!res.ok) {
      const errData: AnthropicErrorResponse = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || res.statusText);
    }

    const completion: AnthropicMessageResponse = await res.json();
    const content = completion.content?.[0]?.text || "";

    return {
      status: "success",
      data: responseHandler(content),
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown Error";
    console.error("[Claude Edit Error]:", errorMessage);

    return {
      status: "error",
      data: responseHandler(errorMessage || "Unknown Error, please retry."),
    };
  }
};
