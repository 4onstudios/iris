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
import cssIcon from "devicon/icons/css3/css3-plain.svg";
import goIcon from "devicon/icons/go/go-original.svg";
import htmlIcon from "devicon/icons/html5/html5-plain.svg";
import javaIcon from "devicon/icons/java/java-plain.svg";
import javascriptIcon from "devicon/icons/javascript/javascript-plain.svg";
import jsonIcon from "devicon/icons/json/json-plain.svg";
import nodeIcon from "devicon/icons/nodejs/nodejs-plain.svg";
import npmIcon from "devicon/icons/npm/npm-original.svg";
import phpIcon from "devicon/icons/php/php-plain.svg";
import pythonIcon from "devicon/icons/python/python-plain.svg";
import reactIcon from "devicon/icons/react/react-original.svg";
import rubyIcon from "devicon/icons/ruby/ruby-plain.svg";
import rustIcon from "devicon/icons/rust/rust-original.svg";
import sassIcon from "devicon/icons/sass/sass-original.svg";
import typescriptIcon from "devicon/icons/typescript/typescript-plain.svg";

export type FileViewerType = "code" | "image" | "video" | "audio" | "pdf";

type IconComponent = typeof Code;

export type FileConfig = {
  language: string;
  icon: IconComponent;
  color: string;
  iconSource?: string;
  preview?: boolean;
  viewerType?: Exclude<FileViewerType, "code">;
};

export type FolderConfig = {
  color: string;
};

const getExtension = (filename?: string): string => {
  if (!filename) return "";
  const lastDot = filename.lastIndexOf(".");
  return lastDot > 0 ? filename.slice(lastDot + 1).toLowerCase() : "";
};

const FILE_CONFIGS: Record<string, FileConfig> = {
  // JavaScript/TypeScript
  js: { language: "javascript", icon: Code, color: "#f7df1e", iconSource: javascriptIcon },
  jsx: { language: "javascript", icon: Atom, color: "#61dafb", iconSource: reactIcon },
  ts: { language: "typescript", icon: Code, color: "#3178c6", iconSource: typescriptIcon },
  tsx: { language: "typescript", icon: Atom, color: "#3178c6", iconSource: reactIcon },

  // Web
  html: { language: "html", icon: Globe, color: "#e34f26", iconSource: htmlIcon },
  css: { language: "css", icon: Palette, color: "#1572b6", iconSource: cssIcon },
  scss: { language: "scss", icon: Palette, color: "#cf649a", iconSource: sassIcon },

  // Config/Data
  json: { language: "json", icon: Gear, color: "#cbcb41", iconSource: jsonIcon },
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
  py: { language: "python", icon: Code, color: "#3776ab", iconSource: pythonIcon },
  gd: { language: "gdscript", icon: Code, color: "#f7df1e" },
  java: { language: "java", icon: Code, color: "#ed8b00", iconSource: javaIcon },
  php: { language: "php", icon: Code, color: "#777bb4", iconSource: phpIcon },
  rb: { language: "ruby", icon: Code, color: "#cc342d", iconSource: rubyIcon },
  go: { language: "go", icon: Code, color: "#00add8", iconSource: goIcon },
  rs: { language: "rust", icon: Code, color: "#dea584", iconSource: rustIcon },
};

const FILE_NAME_CONFIGS: Record<string, FileConfig> = {
  "cargo.toml": { language: "toml", icon: Gear, color: "#dea584", iconSource: rustIcon },
  "package.json": { language: "json", icon: Gear, color: "#cb3837", iconSource: npmIcon },
  "package-lock.json": { language: "json", icon: Gear, color: "#cb3837", iconSource: npmIcon },
  "node_modules": { language: "folder", icon: Files, color: "#83cd29", iconSource: nodeIcon },
};

const FOLDER_CONFIGS: Record<string, FolderConfig> = {
  src: { color: "#42a5f5" },
  test: { color: "#fbc02d" },
  tests: { color: "#fbc02d" },
  __tests__: { color: "#fbc02d" },
  config: { color: "#90a4ae" },
  docs: { color: "#5c9ded" },
  public: { color: "#66bb6a" },
  assets: { color: "#ab47bc" },
  scripts: { color: "#ffb74d" },
  node_modules: { color: "#83cd29" },
};

export const getFileConfig = (filename?: string): FileConfig => {
  const normalizedFilename = filename?.split(/[\\/]/).pop()?.toLowerCase() || "";
  const namedConfig = FILE_NAME_CONFIGS[normalizedFilename];
  if (namedConfig) return namedConfig;

  const ext = getExtension(filename);

  return (
    FILE_CONFIGS[ext] || {
      language: "plaintext",
      icon: Files,
      color: "#666666",
    }
  );
};

export const getFolderConfig = (folderName?: string): FolderConfig => {
  const normalizedFolderName = folderName?.toLowerCase() || "";
  return FOLDER_CONFIGS[normalizedFolderName] || { color: "var(--color-folder, #dcb67a)" };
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
