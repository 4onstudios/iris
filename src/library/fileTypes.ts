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

export const getFileConfig = (filename) => {
  const lastDot = filename.lastIndexOf(".");
  const ext = lastDot > 0 ? filename.slice(lastDot + 1).toLowerCase() : "";

  const configs = {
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

export const isTextFile = (filename) => {
  const config = getFileConfig(filename);
  return !config.preview && config.language !== "image";
};

export const isImageFile = (filename) => {
  const config = getFileConfig(filename);
  return config.language === "image" || config.language === "svg";
};
