import { responseHandler, type ChatResponseMessage } from "./utils";
import { createSafeLLM, type SafetyRequest } from "../library/safetyMiddleware";

type ChatRole = "system" | "user" | "assistant" | "tool";

type ChatMessage = {
  role: ChatRole;
  content: string;
  [key: string]: unknown;
};

type ProviderResponse = {
  status: "success" | "error";
  data: ChatResponseMessage;
};

type OpenAIChatCompletionResponse = {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
};

type OpenAIEditResponse = {
  choices?: Array<{
    text?: string;
  }>;
};

type SafetyError = Error & {
  code?: string;
};

const apiKey = process.env.OPENAI_API_KEY;

// Raw LLM handler (internal use only - always use safeChatGPT instead)
const rawChatGPT = async (
  messageList: ChatMessage[],
  dev = false,
  model = "gpt-3.5-turbo"
): Promise<ProviderResponse> => {
  const endpoint = dev
    ? "http://localhost:8003/v1/chat/completions"
    : "https://api.openai.com/v1/chat/completions";

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages: messageList }),
    });

    if (!res.ok) throw new Error(res.statusText);
    const completion: OpenAIChatCompletionResponse = await res.json();
    const content = completion.choices?.[0]?.message?.content ?? "";

    return {
      status: "success",
      data: responseHandler(content),
    };
  } catch (error) {
    return {
      status: "error",
      data: responseHandler("Unknown Error, please retry."),
    };
  }
};

// Wrapped handler that converts format for safety middleware
const wrappedRawHandler = async (req: SafetyRequest): Promise<ProviderResponse> => {
  const messages = req.messages.map((m) => ({
    role: m.role as ChatRole,
    content: m.content,
  }));
  const dev = (req.metadata?.dev as boolean | undefined) || false;
  const model = (req.metadata?.model as string | undefined) || "gpt-3.5-turbo";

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
// eslint-disable-next-line no-unused-vars
}) as (req: SafetyRequest) => Promise<ProviderResponse>;

// Main chatgpt function with safety middleware
const chatgpt = async (
  messageList: ChatMessage[],
  dev = false,
  model = "gpt-3.5-turbo"
): Promise<ProviderResponse> => {
  try {
    return await safeLLMHandler({
      messages: messageList,
      metadata: { dev, model },
    });
  } catch (error) {
    const safetyError = error as SafetyError;

    // Handle security blocks gracefully
    if (
      safetyError.code === "SECURITY_BLOCK_SECRETS" ||
      safetyError.code === "SECURITY_BLOCK_PII"
    ) {
      return {
        status: "error",
        data: responseHandler(
          "Your request contains sensitive information and has been blocked for security. Please remove API keys, credentials, or personal data."
        ),
      };
    }

    return {
      status: "error",
      data: responseHandler("Unknown Error, please retry."),
    };
  }
};

const editModel = "code-davinci-edit-001";

export const codeEditOpenAI = async (
  input: string,
  instruction: string,
  dev = false
): Promise<ProviderResponse> => {
  const endpoint = dev
    ? "http://localhost:8003/v1/v1/edits"
    : "https://api.openai.com/v1/edits";

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: editModel, input, instruction }),
    });

    if (!res.ok) throw new Error(res.statusText);
    const result: OpenAIEditResponse = await res.json();

    return {
      status: "success",
      data: responseHandler(result.choices?.[0]?.text ?? ""),
    };
  } catch (error) {
    return {
      status: "error",
      data: responseHandler("Unknown Error, please retry."),
    };
  }
};

export default chatgpt;
