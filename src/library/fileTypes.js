export const getFileConfig = (filename) => {
  const lastDot = filename.lastIndexOf(".");
  const ext = (lastDot > 0) ? filename.slice(lastDot + 1).toLowerCase() : "";
  
  const configs = {
    // JavaScript/TypeScript
    "js": { language: "javascript", icon: "📄", color: "#f7df1e" },
    "jsx": { language: "javascript", icon: "⚛️", color: "#61dafb" },
    "ts": { language: "typescript", icon: "📘", color: "#3178c6" },
    "tsx": { language: "typescript", icon: "⚛️", color: "#3178c6" },
    
    // Web
    "html": { language: "html", icon: "🌐", color: "#e34f26" },
    "css": { language: "css", icon: "🎨", color: "#1572b6" },
    "scss": { language: "scss", icon: "🎨", color: "#cf649a" },
    
    // Config/Data
    "json": { language: "json", icon: "⚙️", color: "#000000" },
    "yaml": { language: "yaml", icon: "📋", color: "#cb171e" },
    "yml": { language: "yaml", icon: "📋", color: "#cb171e" },
    "xml": { language: "xml", icon: "📄", color: "#005a9c" },
    
    // Documentation
    "md": { language: "markdown", icon: "📝", color: "#083fa1" },
    "txt": { language: "plaintext", icon: "📄", color: "#666666" },
    
    // Images
    "png": { language: "image", icon: "🖼️", color: "#4caf50", preview: true },
    "jpg": { language: "image", icon: "🖼️", color: "#4caf50", preview: true },
    "jpeg": { language: "image", icon: "🖼️", color: "#4caf50", preview: true },
    "gif": { language: "image", icon: "🖼️", color: "#4caf50", preview: true },
    "svg": { language: "svg", icon: "🎨", color: "#ff9800", preview: true },
    
    // Other
    "py": { language: "python", icon: "🐍", color: "#3776ab" },
    "java": { language: "java", icon: "☕", color: "#ed8b00" },
    "php": { language: "php", icon: "🐘", color: "#777bb4" },
    "rb": { language: "ruby", icon: "💎", color: "#cc342d" },
    "go": { language: "go", icon: "🐹", color: "#00add8" },
    "rs": { language: "rust", icon: "🦀", color: "#dea584" },
  };
  
  return configs[ext] || {
    language: "plaintext",
    icon: "📄",
    color: "#666666"
  };
};

export const isTextFile = (filename) => {
  const config = getFileConfig(filename);
  return !config.preview && config.language !== "image";
};

export const isImageFile = (filename) => {
  const config = getFileConfig(filename);
  return config.language === "image" || config.language === "svg";
};