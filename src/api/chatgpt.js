import axios from "axios";

import { responseHandler } from "./utils";
import { createSafeLLM } from "../library/safetyMiddleware";

const apiKey = process.env.OPENAI_API_KEY;

axios.defaults.headers.post["Content-Type"] = "application/json";

// Raw LLM handler (internal use only - always use safeChatGPT instead)
const rawChatGPT = async (
  messageList,
  dev = false,
  model = "gpt-3.5-turbo"
) => {
  const endpoint = dev
    ? "http://localhost:8003/v1/chat/completions"
    : "https://api.openai.com/v1/chat/completions";

  try {
    const completion = await axios({
      url: endpoint,
      method: "post",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      data: {
        model,
        messages: messageList,
      },
    });
    return {
      status: "success",
      data: responseHandler(completion.data.choices[0].message.content),
    };
  } catch (error) {
    return {
      status: "error",
      data: {
        message: responseHandler("Unknown Error, please retry."),
      },
    };
  }
};

// Wrapped handler that converts format for safety middleware
const wrappedRawHandler = async (req) => {
  const { messages, metadata } = req;
  const dev = metadata?.dev || false;
  const model = metadata?.model || "gpt-3.5-turbo";

  return rawChatGPT(messages, dev, model);
};

// Safe LLM with redaction middleware
const safeLLMHandler = createSafeLLM(wrappedRawHandler, {
  blockOnSecrets: true,
  blockOnPII: false,
  onAudit: (event) => {
    if (event.redactionCount > 0) {
      console.warn("[ChatGPT Safety]", {
        redacted: event.redactionCount,
        types: event.redactionTypes,
        timestamp: event.timestamp,
      });
    }
  },
  onBlock: (event) => {
    console.error("[ChatGPT Safety] BLOCKED REQUEST:", event.reason);
  },
});

// Main chatgpt function with safety middleware
const chatgpt = async (messageList, dev = false, model = "gpt-3.5-turbo") => {
  try {
    return await safeLLMHandler({
      messages: messageList,
      metadata: { dev, model },
    });
  } catch (error) {
    // Handle security blocks gracefully
    if (
      error.code === "SECURITY_BLOCK_SECRETS" ||
      error.code === "SECURITY_BLOCK_PII"
    ) {
      return {
        status: "error",
        data: {
          message: responseHandler(
            "Your request contains sensitive information and has been blocked for security. Please remove API keys, credentials, or personal data."
          ),
        },
      };
    }

    return {
      status: "error",
      data: {
        message: responseHandler("Unknown Error, please retry."),
      },
    };
  }
};

const editModel = "code-davinci-edit-001";

export const codeEditOpenAI = async (input, instruction, dev = false) => {
  const endpoint = dev
    ? "http://localhost:8003/v1/v1/edits"
    : "https://api.openai.com/v1/edits";

  try {
    const result = await axios({
      url: endpoint,
      method: "post",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      data: {
        model: editModel,
        input,
        instruction,
      },
    });
    return {
      status: "success",
      data: responseHandler(result.data.choices[0].text),
    };
  } catch (error) {
    return {
      status: "error",
      data: {
        message: responseHandler("Unknown Error, please retry."),
      },
    };
  }
};

export default chatgpt;
