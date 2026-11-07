import { isExtensionTabPath } from "../../addons/extensions";
import type { AnyRecord } from "./core";

const MAX_INLINE_CONTEXT_FILE_SIZE = 1024 * 1024;
const MAX_INLINE_IMAGE_CONTEXT_FILE_SIZE = 5 * 1024 * 1024;
const INLINE_TEXT_FILE_EXTENSIONS = new Set([
  "c",
  "cc",
  "cpp",
  "cs",
  "css",
  "csv",
  "go",
  "h",
  "hpp",
  "html",
  "java",
  "js",
  "json",
  "jsx",
  "md",
  "php",
  "py",
  "rb",
  "rs",
  "sh",
  "sql",
  "svg",
  "ts",
  "tsx",
  "txt",
  "xml",
  "yaml",
  "yml",
]);

const canInlineContextFile = (fileObject: AnyRecord | null | undefined): boolean => {
  if (!fileObject) {
    return false;
  }

  if (
    typeof fileObject.size === "number" &&
    fileObject.size > MAX_INLINE_CONTEXT_FILE_SIZE
  ) {
    return false;
  }

  const mimeType = (fileObject.type || "").toLowerCase();
  if (
    mimeType.startsWith("text/") ||
    /^(application\/(json|javascript|ld\+json|sql|toml|typescript|x-httpd-php|x-sh|xml))$/.test(
      mimeType,
    )
  ) {
    return true;
  }

  const extension = fileObject.name?.split(".").pop()?.toLowerCase();
  return INLINE_TEXT_FILE_EXTENSIONS.has(extension);
};

export const getContextFileId = (file: AnyRecord | null | undefined): string => {
  if (!file) {
    return "";
  }

  if (typeof file.id === "string" && file.id.length > 0) {
    return file.id;
  }

  const p = file.path;
  if (typeof p === "string" && p.length > 0) {
    if (p.startsWith("blob:") || /[\\/]/.test(p) || /^[A-Za-z]:/.test(p)) {
      return p;
    }
  }

  if (
    file.name &&
    typeof file.size === "number" &&
    typeof file.lastModified === "number"
  ) {
    return `${file.name}::${file.size}::${file.lastModified}::${
      file.type || ""
    }`;
  }

  return p || file.name || "";
};

const isReleaseNotesContextEntry = (
  file: AnyRecord | null | undefined,
): boolean => {
  const path = file?.path;
  return typeof path === "string" && path.startsWith("release://");
};

const isExtensionContextEntry = (
  file: AnyRecord | null | undefined,
): boolean => {
  const p = file?.path;
  return isExtensionTabPath(typeof p === "string" ? p : null);
};

const CONTEXT_EXCLUSION_MATCHERS: Array<
  (file: AnyRecord | null | undefined) => boolean
> = [isReleaseNotesContextEntry, isExtensionContextEntry];

export const isExcludedContextEntry = (
  file: AnyRecord | null | undefined,
): boolean => {
  return CONTEXT_EXCLUSION_MATCHERS.some((matcher) => matcher(file));
};

export const getContextFileReference = (
  file: AnyRecord,
): AnyRecord | null => {
  if (typeof file.content === "string") {
    return null;
  }

  const filePath = typeof file.path === "string" ? file.path : "";
  if (
    !filePath.startsWith("/") &&
    !/^[A-Za-z]:[\\/]/.test(filePath) &&
    !filePath.startsWith("\\\\")
  ) {
    return null;
  }

  return {
    name: file.name,
    path: filePath,
    size: file.size ?? file.fileObject?.size,
    type: file.type || file.fileObject?.type,
    content: null,
  };
};

export const buildContextFilePayload = async (
  fileObject: AnyRecord | null | undefined,
  baseFile: AnyRecord,
): Promise<AnyRecord> => {
  const reference = getContextFileReference({ ...baseFile, fileObject });
  if (reference) {
    return reference;
  }

  const contextFile = {
    name: baseFile.name,
    path: baseFile.path,
    size: fileObject?.size ?? baseFile.size,
    type: fileObject?.type || baseFile.type,
    content: typeof baseFile.content === "string" ? baseFile.content : null,
    skippedReason: undefined,
  };

  if (typeof baseFile.content === "string" || !fileObject) {
    return contextFile;
  }

  const mimeType = String(fileObject.type || baseFile.type || "").toLowerCase();
  if (mimeType.startsWith("image/")) {
    if (
      typeof fileObject.size === "number" &&
      fileObject.size > MAX_INLINE_IMAGE_CONTEXT_FILE_SIZE
    ) {
      return {
        ...contextFile,
        skippedReason: "Image exceeds inline context size limit",
      };
    }

    try {
      const arrayBuffer = await fileObject.arrayBuffer();
      let binary = "";
      const bytes = new Uint8Array(arrayBuffer);
      const chunkSize = 0x8000;
      for (let index = 0; index < bytes.length; index += chunkSize) {
        const chunk = bytes.subarray(index, index + chunkSize);
        binary += String.fromCharCode(...chunk);
      }
      const imageDataUrl = `data:${mimeType || "image/png"};base64,${btoa(binary)}`;

      return {
        ...contextFile,
        content: null,
        previewUrl: imageDataUrl,
        imageDataUrl,
      };
    } catch {
      return {
        ...contextFile,
        skippedReason: "Failed to encode image for context",
      };
    }
  }

  if (!canInlineContextFile(fileObject)) {
    const skippedReason =
      typeof fileObject.size === "number" &&
      fileObject.size > MAX_INLINE_CONTEXT_FILE_SIZE
        ? "File exceeds inline context size limit"
        : "File type is not supported for inline context";

    return {
      ...contextFile,
      content: null,
      skippedReason,
    };
  }

  return {
    ...contextFile,
    content: await fileObject.text(),
  };
};
