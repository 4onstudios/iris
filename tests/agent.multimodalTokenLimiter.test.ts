import {
  MultimodalTokenLimiterProcessor,
  redactMultimodalPayloads,
} from "../api/core/agent/utils/multimodalTokenLimiter";

describe("redactMultimodalPayloads", () => {
  it("temporarily replaces image data while preserving text and restoring the payload", () => {
    const image = "data:image/png;base64," + "a".repeat(400_000);
    const messages = [
      {
        role: "user",
        content: {
          parts: [
            { type: "text", text: "Describe this image" },
            { type: "image", image, mediaType: "image/png" },
          ],
        },
      },
    ];

    const restore = redactMultimodalPayloads(messages);

    expect(messages[0].content.parts[0]).toEqual({
      type: "text",
      text: "Describe this image",
    });
    expect(messages[0].content.parts[1].image).toBe("[multimodal image]");

    restore();

    expect(messages[0].content.parts[1].image).toBe(image);
  });

  it("handles Mastra-normalized URL images and array content", () => {
    const image = new URL("data:image/png;base64," + "a".repeat(400_000));
    const messages = [
      {
        role: "user",
        content: [
          { type: "text", text: "Describe this image" },
          { type: "image", image, mediaType: "image/png" },
        ],
      },
    ];

    const restore = redactMultimodalPayloads(messages);

    expect(messages[0].content[1].image).toBe("[multimodal image]");

    restore();

    expect(messages[0].content[1].image).toBe(image);
  });

  it("handles image file parts", () => {
    const data = "a".repeat(400_000);
    const messages = [
      {
        role: "user",
        content: {
          parts: [{ type: "file", data, mediaType: "image/png" }],
        },
      },
    ];

    const restore = redactMultimodalPayloads(messages);

    expect(messages[0].content.parts[0].data).toBe("[multimodal image]");

    restore();

    expect(messages[0].content.parts[0].data).toBe(data);
  });

  it("lets a large normalized image pass Mastra token limiting", async () => {
    const image = new URL("data:image/png;base64," + "a".repeat(400_000));
    const message = {
      id: "message-1",
      role: "user",
      content: {
        parts: [
          { type: "text", text: "Describe this image" },
          { type: "image", image, mediaType: "image/png" },
        ],
      },
    };
    const removeByIds = jest.fn();
    const processor = new MultimodalTokenLimiterProcessor(1_000);

    await processor.processInputStep({
      messageList: {
        get: { all: { db: () => [message] } },
        getAllSystemMessages: () => [],
        removeByIds,
      },
    } as any);

    expect(removeByIds).not.toHaveBeenCalled();
    expect(message.content.parts[1].image).toBe(image);
  });
});