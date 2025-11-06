/**
 * Tauri Integration Utilities
 *
 * Provides seamless integration between web and desktop environments.
 * Falls back to web behavior when running in browser.
 */

// Check if running in Tauri
export const isTauri = () => {
  return typeof window !== "undefined" && window.__TAURI__ !== undefined;
};

// Lazy load Tauri APIs only when in Tauri environment
let tauriAPIs = null;

const loadTauriAPIs = async () => {
  if (!isTauri()) return null;

  if (!tauriAPIs) {
    try {
      tauriAPIs = await import("@tauri-apps/api");
    } catch (error) {
      console.warn("Tauri APIs not available:", error);
      return null;
    }
  }
  return tauriAPIs;
};

/**
 * File System Operations
 */
export const fileSystem = {
  /**
   * Read file from disk (Tauri only)
   */
  readFile: async (path) => {
    const apis = await loadTauriAPIs();
    if (!apis) {
      throw new Error("File system operations only available in desktop app");
    }

    const { readTextFile } = apis.fs;
    return await readTextFile(path);
  },

  /**
   * Write file to disk (Tauri only)
   */
  writeFile: async (path, content) => {
    const apis = await loadTauriAPIs();
    if (!apis) {
      throw new Error("File system operations only available in desktop app");
    }

    const { writeTextFile } = apis.fs;
    return await writeTextFile(path, content);
  },

  /**
   * Open file dialog
   */
  openFileDialog: async (options = {}) => {
    const apis = await loadTauriAPIs();
    if (!apis) {
      // Fallback to web file input
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.multiple = options.multiple || false;
        input.accept = options.filters?.[0]?.extensions?.join(",") || "*";

        input.onchange = (e) => {
          const files = Array.from(e.target.files);
          resolve(files.length === 1 && !options.multiple ? files[0] : files);
        };

        input.click();
      });
    }

    const { open } = apis.dialog;
    return await open(options);
  },

  /**
   * Save file dialog
   */
  saveFileDialog: async (options = {}) => {
    const apis = await loadTauriAPIs();
    if (!apis) {
      throw new Error("Save dialog only available in desktop app");
    }

    const { save } = apis.dialog;
    return await save(options);
  },
};

/**
 * Window Operations
 */
export const windowOps = {
  /**
   * Get current window
   */
  getCurrent: async () => {
    const apis = await loadTauriAPIs();
    if (!apis) return null;

    const { appWindow } = apis.window;
    return appWindow;
  },

  /**
   * Minimize window
   */
  minimize: async () => {
    const window = await windowOps.getCurrent();
    if (window) await window.minimize();
  },

  /**
   * Maximize/unmaximize window
   */
  toggleMaximize: async () => {
    const window = await windowOps.getCurrent();
    if (window) await window.toggleMaximize();
  },

  /**
   * Close window
   */
  close: async () => {
    const window = await windowOps.getCurrent();
    if (window) await window.close();
  },

  /**
   * Set window title
   */
  setTitle: async (title) => {
    const window = await windowOps.getCurrent();
    if (window) await window.setTitle(title);
  },
};

/**
 * Shell Operations
 */
export const shell = {
  /**
   * Open URL in default browser
   */
  open: async (url) => {
    const apis = await loadTauriAPIs();
    if (!apis) {
      // Fallback to window.open for web
      window.open(url, "_blank");
      return;
    }

    const { open } = apis.shell;
    return await open(url);
  },
};

/**
 * App Metadata
 */
export const app = {
  /**
   * Get app version
   */
  getVersion: async () => {
    const apis = await loadTauriAPIs();
    if (!apis) return "0.0.1-web";

    const { getVersion } = apis.app;
    return await getVersion();
  },

  /**
   * Get app name
   */
  getName: async () => {
    const apis = await loadTauriAPIs();
    if (!apis) return "Airis";

    const { getName } = apis.app;
    return await getName();
  },
};

/**
 * Clipboard Operations
 */
export const clipboard = {
  /**
   * Write text to clipboard
   */
  writeText: async (text) => {
    const apis = await loadTauriAPIs();
    if (!apis) {
      // Fallback to web clipboard API
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      } else {
        console.warn("Clipboard API not available");
      }
      return;
    }

    const { writeText } = apis.clipboard;
    return await writeText(text);
  },

  /**
   * Read text from clipboard
   */
  readText: async () => {
    const apis = await loadTauriAPIs();
    if (!apis) {
      // Fallback to web clipboard API
      if (navigator.clipboard) {
        return await navigator.clipboard.readText();
      } else {
        console.warn("Clipboard API not available");
        return "";
      }
    }

    const { readText } = apis.clipboard;
    return await readText();
  },
};

/**
 * Notifications
 */
export const notifications = {
  /**
   * Send a notification
   */
  send: async (title, body) => {
    const apis = await loadTauriAPIs();
    if (!apis) {
      // Fallback to web notifications
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(title, { body });
      }
      return;
    }

    const { sendNotification } = apis.notification;
    return await sendNotification({ title, body });
  },

  /**
   * Request notification permission
   */
  requestPermission: async () => {
    const apis = await loadTauriAPIs();
    if (!apis) {
      // Fallback to web notifications
      if ("Notification" in window) {
        return await Notification.requestPermission();
      }
      return "denied";
    }

    const { isPermissionGranted, requestPermission } = apis.notification;
    let permission = await isPermissionGranted();
    if (!permission) {
      permission = await requestPermission();
    }
    return permission ? "granted" : "denied";
  },
};

export default {
  isTauri,
  fileSystem,
  windowOps,
  shell,
  app,
  clipboard,
  notifications,
};
