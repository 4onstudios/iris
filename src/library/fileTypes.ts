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
  viewerType?: Exclude<FileViewerType, "code">;
};

const getExtension = (filename?: string): string => {
  if (!filename) return "";
  const lastDot = filename.lastIndexOf(".");
  return lastDot > 0 ? filename.slice(lastDot + 1).toLowerCase() : "";
};

const FILE_CONFIGS: Record<string, FileConfig> = {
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
  png: {
    language: "image",
    icon: Image,
    color: "#4caf50",
    preview: true,
    viewerType: "image",
  },
  jpg: {
    language: "image",
    icon: Image,
    color: "#4caf50",
    preview: true,
    viewerType: "image",
  },
  jpeg: {
    language: "image",
    icon: Image,
    color: "#4caf50",
    preview: true,
    viewerType: "image",
  },
  gif: {
    language: "image",
    icon: Image,
    color: "#4caf50",
    preview: true,
    viewerType: "image",
  },
  svg: {
    language: "svg",
    icon: Palette,
    color: "#ff9800",
    preview: true,
    viewerType: "image",
  },
  webp: {
    language: "image",
    icon: Image,
    color: "#4caf50",
    preview: true,
    viewerType: "image",
  },
  bmp: {
    language: "image",
    icon: Image,
    color: "#4caf50",
    preview: true,
    viewerType: "image",
  },
  ico: {
    language: "image",
    icon: Image,
    color: "#4caf50",
    preview: true,
    viewerType: "image",
  },
  avif: {
    language: "image",
    icon: Image,
    color: "#4caf50",
    preview: true,
    viewerType: "image",
  },

  // Rich previews
  pdf: {
    language: "pdf",
    icon: FileText,
    color: "#d32f2f",
    preview: true,
    viewerType: "pdf",
  },
  mp4: {
    language: "video",
    icon: Files,
    color: "#8e24aa",
    preview: true,
    viewerType: "video",
  },
  webm: {
    language: "video",
    icon: Files,
    color: "#8e24aa",
    preview: true,
    viewerType: "video",
  },
  ogg: {
    language: "video",
    icon: Files,
    color: "#8e24aa",
    preview: true,
    viewerType: "video",
  },
  mov: {
    language: "video",
    icon: Files,
    color: "#8e24aa",
    preview: true,
    viewerType: "video",
  },
  m4v: {
    language: "video",
    icon: Files,
    color: "#8e24aa",
    preview: true,
    viewerType: "video",
  },
  mp3: {
    language: "audio",
    icon: Files,
    color: "#00897b",
    preview: true,
    viewerType: "audio",
  },
  wav: {
    language: "audio",
    icon: Files,
    color: "#00897b",
    preview: true,
    viewerType: "audio",
  },
  aac: {
    language: "audio",
    icon: Files,
    color: "#00897b",
    preview: true,
    viewerType: "audio",
  },
  flac: {
    language: "audio",
    icon: Files,
    color: "#00897b",
    preview: true,
    viewerType: "audio",
  },
  m4a: {
    language: "audio",
    icon: Files,
    color: "#00897b",
    preview: true,
    viewerType: "audio",
  },

  // Other languages
  py: { language: "python", icon: Code, color: "#3776ab" },
  gd: { language: "gdscript", icon: Code, color: "#f7df1e" },
  java: { language: "java", icon: Code, color: "#ed8b00" },
  php: { language: "php", icon: Code, color: "#777bb4" },
  rb: { language: "ruby", icon: Code, color: "#cc342d" },
  go: { language: "go", icon: Code, color: "#00add8" },
  rs: { language: "rust", icon: Code, color: "#dea584" },
};

export const getFileConfig = (filename?: string): FileConfig => {
  const ext = getExtension(filename);

  return (
    FILE_CONFIGS[ext] || {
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
  return resolveFileViewerType(filename) === "image";
};

export const resolveFileViewerType = (filename?: string): FileViewerType => {
  const config = getFileConfig(filename);
  return config.viewerType ?? "code";
};

export const isBinaryPreviewFile = (filename?: string): boolean => {
  return resolveFileViewerType(filename) !== "code";
};
