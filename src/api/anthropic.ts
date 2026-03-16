import axios from "axios";
import type { AxiosError } from "axios";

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

axios.defaults.headers.post["Content-Type"] = "application/json";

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
    const completion = await axios<AnthropicMessageResponse>({
      url: endpoint,
      method: "post",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      data: {
        model,
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: editPrompt,
          },
        ],
      },
    });

    const content = completion.data.content[0]?.text || "";

    return {
      status: "success",
      data: responseHandler(content),
    };
  } catch (error) {
    const axiosError = error as AxiosError<AnthropicErrorResponse>;
    const errorMessage =
      axiosError.response?.data?.error?.message || axiosError.message;
    console.error("[Claude Edit Error]:", errorMessage);

    return {
      status: "error",
      data: responseHandler(errorMessage || "Unknown Error, please retry."),
    };
  }
};
