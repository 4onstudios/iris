import axios from "axios";

import { responseHandler } from "./utils";

const model = "gpt-3.5-turbo";

axios.defaults.headers.post["Content-Type"] = "application/json";

const chatgpt = async (messageList, apiKey, dev = false) => {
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

export default chatgpt;
