import {
  Code,
  Atom,
  Globe,
  Palette,
  Gear,
  FileText,
  Image,
  Files,
} from "../components/icons";

export type FileViewerType = "code" | "image" | "video" | "audio" | "pdf";

type IconComponent = typeof Code;

export type FileConfig = {
  language: string;
  icon: IconComponent;
  color: string;
  preview?: boolean;
};

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "svg",
  "webp",
  "bmp",
  "ico",
  "avif",
]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);
const AUDIO_EXTENSIONS = new Set([
  "mp3",
  "wav",
  "ogg",
  "aac",
  "flac",
  "m4a",
]);
const PDF_EXTENSIONS = new Set(["pdf"]);

const getExtension = (filename?: string): string => {
  if (!filename) return "";
  const lastDot = filename.lastIndexOf(".");
  return lastDot > 0 ? filename.slice(lastDot + 1).toLowerCase() : "";
};

export const getFileConfig = (filename?: string): FileConfig => {
  const ext = getExtension(filename);

  const configs: Record<string, FileConfig> = {
    // JavaScript/TypeScript
    js: { language: "javascript", icon: Code, color: "#f7df1e" },
    jsx: { language: "javascript", icon: Atom, color: "#61dafb" },
    ts: { language: "typescript", icon: Code, color: "#3178c6" },
    tsx: { language: "typescript", icon: Atom, color: "#3178c6" },

    // Web
    html: { language: "html", icon: Globe, color: "#e34f26" },
    css: { language: "css", icon: Palette, color: "#1572b6" },
    scss: { language: "scss", icon: Palette, color: "#cf649a" },

    // Config/Data
    json: { language: "json", icon: Gear, color: "#cbcb41" },
    yaml: { language: "yaml", icon: Gear, color: "#cb171e" },
    yml: { language: "yaml", icon: Gear, color: "#cb171e" },
    xml: { language: "xml", icon: Code, color: "#005a9c" },

    // Documentation
    md: { language: "markdown", icon: FileText, color: "#083fa1" },
    txt: { language: "plaintext", icon: FileText, color: "#666666" },

    // Images
    png: { language: "image", icon: Image, color: "#4caf50", preview: true },
    jpg: { language: "image", icon: Image, color: "#4caf50", preview: true },
    jpeg: { language: "image", icon: Image, color: "#4caf50", preview: true },
    gif: { language: "image", icon: Image, color: "#4caf50", preview: true },
    svg: { language: "svg", icon: Palette, color: "#ff9800", preview: true },
    webp: { language: "image", icon: Image, color: "#4caf50", preview: true },
    bmp: { language: "image", icon: Image, color: "#4caf50", preview: true },
    ico: { language: "image", icon: Image, color: "#4caf50", preview: true },
    avif: { language: "image", icon: Image, color: "#4caf50", preview: true },

    // Rich previews
    pdf: { language: "pdf", icon: FileText, color: "#d32f2f", preview: true },
    mp4: { language: "video", icon: Files, color: "#8e24aa", preview: true },
    webm: { language: "video", icon: Files, color: "#8e24aa", preview: true },
    mov: { language: "video", icon: Files, color: "#8e24aa", preview: true },
    m4v: { language: "video", icon: Files, color: "#8e24aa", preview: true },
    mp3: { language: "audio", icon: Files, color: "#00897b", preview: true },
    wav: { language: "audio", icon: Files, color: "#00897b", preview: true },
    aac: { language: "audio", icon: Files, color: "#00897b", preview: true },
    flac: { language: "audio", icon: Files, color: "#00897b", preview: true },
    m4a: { language: "audio", icon: Files, color: "#00897b", preview: true },

    // Other languages
    py: { language: "python", icon: Code, color: "#3776ab" },
    java: { language: "java", icon: Code, color: "#ed8b00" },
    php: { language: "php", icon: Code, color: "#777bb4" },
    rb: { language: "ruby", icon: Code, color: "#cc342d" },
    go: { language: "go", icon: Code, color: "#00add8" },
    rs: { language: "rust", icon: Code, color: "#dea584" },
  };

  return (
    configs[ext] || {
      language: "plaintext",
      icon: Files,
      color: "#666666",
    }
  );
};

export const isTextFile = (filename?: string): boolean => {
  const config = getFileConfig(filename);
  return !config.preview && config.language !== "image";
};

export const isImageFile = (filename?: string): boolean => {
  const ext = getExtension(filename);
  return IMAGE_EXTENSIONS.has(ext);
};

export const resolveFileViewerType = (filename?: string): FileViewerType => {
  const ext = getExtension(filename);

  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  if (AUDIO_EXTENSIONS.has(ext)) return "audio";
  if (PDF_EXTENSIONS.has(ext)) return "pdf";

  return "code";
};

export const isBinaryPreviewFile = (filename?: string): boolean => {
  return resolveFileViewerType(filename) !== "code";
};
