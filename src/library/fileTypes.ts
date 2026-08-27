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
import materialIconThemeManifest from "material-icon-theme/dist/material-icons.json";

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
  iconSource?: string;
};

type MaterialIconThemeManifest = {
  file?: string;
  folder?: string;
  folderExpanded?: string;
  fileExtensions?: Record<string, string>;
  fileNames?: Record<string, string>;
  folderNames?: Record<string, string>;
  folderNamesExpanded?: Record<string, string>;
  iconDefinitions?: Record<string, { iconPath: string }>;
};

const materialIconTheme = materialIconThemeManifest as MaterialIconThemeManifest;
const MATERIAL_ICON_THEME_ASSET_PATH = "./material-icon-theme";

const getExtension = (filename?: string): string => {
  if (!filename) return "";
  const lastDot = filename.lastIndexOf(".");
  return lastDot > 0 ? filename.slice(lastDot + 1).toLowerCase() : "";
};

const getAssociation = (associations: Record<string, string> | undefined, name: string): string | undefined => {
  return associations?.[name] || associations?.[name.toLowerCase()];
};

const getMaterialIconSource = (iconId: string | undefined): string | undefined => {
  const iconPath = iconId && materialIconTheme.iconDefinitions?.[iconId]?.iconPath;
  const filename = iconPath?.split("/").pop();
  return filename ? `${MATERIAL_ICON_THEME_ASSET_PATH}/${filename}` : undefined;
};

const withMaterialIcon = (config: FileConfig | undefined, iconId: string | undefined): FileConfig => {
  const materialIconSource = getMaterialIconSource(iconId);
  return {
    language: config?.language || "plaintext",
    icon: config?.icon || Files,
    color: config?.color || "#666666",
    iconSource: materialIconSource,
    preview: config?.preview,
    viewerType: config?.viewerType,
  };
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

const FILE_NAME_CONFIGS: Record<string, FileConfig> = {
  "cargo.toml": { language: "toml", icon: Gear, color: "#dea584" },
  "package.json": { language: "json", icon: Gear, color: "#cb3837" },
  "package-lock.json": { language: "json", icon: Gear, color: "#cb3837" },
  "node_modules": { language: "folder", icon: Files, color: "#83cd29" },
  "tsconfig.json": { language: "json", icon: Gear, color: "#3178c6" },
  "jsconfig.json": { language: "json", icon: Gear, color: "#f7df1e" },
  ".gitignore": { language: "plaintext", icon: FileText, color: "#f4511e" },
  ".env": { language: "plaintext", icon: Gear, color: "#ecd53f" },
  "dockerfile": { language: "docker", icon: Files, color: "#2496ed" },
  "readme.md": { language: "markdown", icon: FileText, color: "#5c9ded" },
};

const FOLDER_CONFIGS: Record<string, FolderConfig> = {
  src: { color: "#42a5f5" },
  lib: { color: "#42a5f5" },
  components: { color: "#ec407a" },
  api: { color: "#26a69a" },
  server: { color: "#26a69a" },
  test: { color: "#fbc02d" },
  tests: { color: "#fbc02d" },
  __tests__: { color: "#fbc02d" },
  config: { color: "#90a4ae" },
  ".github": { color: "#181616" },
  docs: { color: "#5c9ded" },
  public: { color: "#66bb6a" },
  assets: { color: "#ab47bc" },
  scripts: { color: "#ffb74d" },
  build: { color: "#ffb74d" },
  dist: { color: "#ffb74d" },
  coverage: { color: "#66bb6a" },
  database: { color: "#26a69a" },
  node_modules: { color: "#83cd29" },
};

export const getFileConfig = (filename?: string): FileConfig => {
  const basename = filename?.split(/[\\/]/).pop() || "";
  const normalizedFilename = basename.toLowerCase();
  const namedConfig = FILE_NAME_CONFIGS[normalizedFilename];
  const ext = getExtension(filename);
  const materialIconId =
    getAssociation(materialIconTheme.fileNames, basename) ||
    getAssociation(materialIconTheme.fileExtensions, ext) ||
    materialIconTheme.file;

  return withMaterialIcon(
    namedConfig || FILE_CONFIGS[ext],
    materialIconId,
  );
};

export const getFolderConfig = (folderName?: string, isExpanded = false): FolderConfig => {
  const normalizedFolderName = folderName?.toLowerCase() || "";
  const configuredFolder = FOLDER_CONFIGS[normalizedFolderName];
  const associations = isExpanded
    ? materialIconTheme.folderNamesExpanded
    : materialIconTheme.folderNames;
  const materialIconId =
    getAssociation(associations, folderName || "") ||
    (isExpanded ? materialIconTheme.folderExpanded : materialIconTheme.folder);

  return {
    color: configuredFolder?.color || "var(--color-folder, #dcb67a)",
    iconSource: getMaterialIconSource(materialIconId),
  };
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
