import axios from "axios";

import { responseHandler } from "./utils";

const apiKey = process.env.ANTHROPIC_API_KEY;

axios.defaults.headers.post["Content-Type"] = "application/json";

// Code editing function using Claude (similar to codeEditOpenAI)
export const codeEditClaude = async (
  input,
  instruction,
  dev = false,
  model = "claude-3-5-sonnet-20241022"
) => {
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
    const completion = await axios({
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
    const errorMessage = error.response?.data?.error?.message || error.message;
    console.error("[Claude Edit Error]:", errorMessage);

    return {
      status: "error",
      data: {
        message: responseHandler(
          errorMessage || "Unknown Error, please retry."
        ),
      },
    };
  }
};
