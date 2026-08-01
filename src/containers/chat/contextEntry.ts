import type { AnyRecord } from "./core";

export type ContextEntryKind = "file" | "folder" | "image";

const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+\-.]*:/;

const isPreviewUrl = (value: string): boolean => {
  const trimmed = value.trim();
  return (
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("http:") ||
    trimmed.startsWith("https:") ||
    trimmed.startsWith("file:") ||
    URL_SCHEME_RE.test(trimmed)
  );
};

export const getContextEntryKind = (
  file: AnyRecord | null | undefined,
): ContextEntryKind => {
  if (!file) {
    return "file";
  }

  if (file.type === "folder") {
    return "folder";
  }

  const mimeType = String(file.type || "").toLowerCase();
  if (mimeType === "image" || mimeType.startsWith("image/")) {
    return "image";
  }

  if (typeof file.imageDataUrl === "string" && file.imageDataUrl.startsWith("data:image/")) {
    return "image";
  }

  if (typeof file.previewUrl === "string" && isPreviewUrl(file.previewUrl)) {
    return "image";
  }

  if (typeof file.imageUrl === "string" && isPreviewUrl(file.imageUrl)) {
    return "image";
  }

  return "file";
};

export const getContextPreviewSource = (
  file: AnyRecord | null | undefined,
): string | null => {
  if (!file || getContextEntryKind(file) !== "image") {
    return null;
  }

  const candidates = [file.imageDataUrl, file.previewUrl, file.imageUrl, file.path];

  for (const candidate of candidates) {
    if (typeof candidate !== "string") {
      continue;
    }

    const trimmed = candidate.trim();
    if (trimmed.startsWith("data:image/") || isPreviewUrl(trimmed)) {
      return trimmed;
    }
  }

  return null;
};

export const estimateContextEntryTokens = (
  file: AnyRecord | null | undefined,
): number => {
  if (!file) {
    return 0;
  }

  const content = typeof file.content === "string" ? file.content : "";
  if (content.length > 0) {
    return Math.ceil(content.length / 4);
  }

  const imageDataUrl = typeof file.imageDataUrl === "string" ? file.imageDataUrl : "";
  if (imageDataUrl.length > 0) {
    return Math.ceil(imageDataUrl.length / 4);
  }

  const size = typeof file.size === "number" ? file.size : 0;
  if (size > 0) {
    return Math.ceil(size / 4);
  }

  return 0;
};

export const stripContextPreviewFields = <T extends AnyRecord>(file: T): T => {
  const { previewUrl: _previewUrl, ...rest } = file;
  return rest as T;
};
