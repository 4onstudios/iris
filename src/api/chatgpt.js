import axios from "axios";

import { responseHandler } from "./utils";

const apiKey = process.env.OPENAI_API_KEY;

const model = "gpt-3.5-turbo";

axios.defaults.headers.post["Content-Type"] = "application/json";

const chatgpt = async (messageList, dev = false) => {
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
