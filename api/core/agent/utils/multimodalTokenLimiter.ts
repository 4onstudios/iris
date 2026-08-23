import { TokenLimiterProcessor } from "@mastra/core/processors";
import type { ProcessInputStepArgs } from "@mastra/core/processors";

type MutableRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is MutableRecord =>
  typeof value === "object" && value !== null;

const getMessageParts = (message: MutableRecord): unknown[] => {
  if (Array.isArray(message.content)) {
    return message.content;
  }
  if (isRecord(message.content) && Array.isArray(message.content.parts)) {
    return message.content.parts;
  }
  return [];
};

const isImagePart = (part: MutableRecord): boolean => {
  if (part.type === "image" || part.type === "image-data" || part.type === "image-url") {
    return true;
  }

  const mediaType =
    typeof part.mediaType === "string"
      ? part.mediaType
      : typeof part.mimeType === "string"
        ? part.mimeType
        : "";
  return part.type === "file" && mediaType.startsWith("image/");
};

const redactPartPayload = (
  part: MutableRecord,
  restorations: Array<() => void>,
): void => {
  for (const key of ["image", "data", "url"] as const) {
    if (!(key in part)) {
      continue;
    }

    const payload = part[key];
    part[key] = "[multimodal image]";
    restorations.push(() => {
      part[key] = payload;
    });
  }
};

export const redactMultimodalPayloads = (
  messages: unknown[],
): (() => void) => {
  const restorations: Array<() => void> = [];

  for (const message of messages) {
    if (!isRecord(message)) {
      continue;
    }

    for (const part of getMessageParts(message)) {
      if (!isRecord(part) || !isImagePart(part)) {
        continue;
      }
      redactPartPayload(part, restorations);
    }
  }

  return () => {
    for (const restore of restorations) {
      restore();
    }
  };
};

export class MultimodalTokenLimiterProcessor extends TokenLimiterProcessor {
  override async processInputStep(args: ProcessInputStepArgs): Promise<void> {
    const messages = args.messageList.get.all.db();
    const restore = redactMultimodalPayloads(messages);

    try {
      await super.processInputStep(args);
    } finally {
      restore();
    }
  }
}