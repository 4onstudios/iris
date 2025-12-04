/**
 * Tauri Integration Utilities (v2)
 *
 * Provides seamless integration between web and desktop environments.
 * Falls back to web behavior when running in browser.
 */

//  Synchronous Tauri detection for v2
export const isTauri = () => {
  if (typeof window === "undefined") return false;

  // Check for Tauri v2 internals
  const hasTauriInternals =
    typeof window.__TAURI_INTERNALS__ !== "undefined" ||
    typeof window.__TAURI_INVOKE__ !== "undefined" ||
    typeof window.__TAURI_IPC__ !== "undefined";

  // Check protocol
  const isTauriProtocol = window.location.protocol === "tauri:";

  // Check user agent
  const hasTauriUserAgent = navigator.userAgent.includes("Tauri");

  return hasTauriInternals || isTauriProtocol || hasTauriUserAgent;
};

/**
 * File System Operations (Tauri v2)
 */
export const fileSystem = {
  /**
   * Read text file
   */
  readFile: async (path) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }

    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    return await readTextFile(path);
  },

  /**
   * Write text file
   */
  writeFile: async (path, content) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }

    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    return await writeTextFile(path, content);
  },

  /**
   * Read directory
   */
  readDir: async (path, options = {}) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }

    const { readDir } = await import("@tauri-apps/plugin-fs");

    const finalOptions = {
      ...options,
      recursive: false, // Match File System Access API behavior
    };

    console.log(`🔍 Tauri readDir: ${path}`, finalOptions);

    const entries = await readDir(path, finalOptions);

    console.log(` Tauri readDir returned ${entries.length} entries`);

    // return await readDir(path, options);

    return entries.map(entry => ({
      ...entry,
      path: entry.path ? entry.path.replace(/\\/g, '/') : undefined
    }));

  },

  /**
   * Check if path exists
   */
  exists: async (path) => {
    if (!isTauri()) return false;

    const { exists } = await import("@tauri-apps/plugin-fs");
    return await exists(path);
  },

  /**
   * Create directory
   */
  mkdir: async (path, options = {}) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }

    const { mkdir } = await import("@tauri-apps/plugin-fs");
    return await mkdir(path, options);
  },

  /**
   * Remove file or directory
   */
  remove: async (path, options = {}) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }

    const { remove } = await import("@tauri-apps/plugin-fs");
    return await remove(path, options);
  },

  /**
   * Rename/move file or directory
   */
  rename: async (oldPath, newPath) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }

    const { rename } = await import("@tauri-apps/plugin-fs");
    return await rename(oldPath, newPath);
  },
};

/**
 * Dialog Operations (Tauri v2)
 */
export const dialog = {
  /**
   * Open file/folder picker
   */
  open: async (options = {}) => {
    if (!isTauri()) {
      // Fallback to web file input
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";

        if (options.directory) {
          input.webkitdirectory = true;
          input.directory = true;
        }

        input.multiple = options.multiple || false;

        input.onchange = (e) => {
          const files = Array.from(e.target.files);
          resolve(files.length === 1 && !options.multiple ? files[0] : files);
        };

        input.click();
      });
    }

    const { open } = await import("@tauri-apps/plugin-dialog");
    return await open(options);
  },

  /**
   * Save file dialog
   */
  save: async (options = {}) => {
    if (!isTauri()) {
      throw new Error("Save dialog only available in desktop app");
    }

    const { save } = await import("@tauri-apps/plugin-dialog");
    return await save(options);
  },

  /**
   * Show message dialog
   */
  message: async (message, options = {}) => {
    if (!isTauri()) {
      alert(message);
      return;
    }

    const { message: showMessage } = await import("@tauri-apps/plugin-dialog");
    return await showMessage(message, options);
  },

  /**
   * Show confirmation dialog
   */
  confirm: async (message, options = {}) => {
    if (!isTauri()) {
      return confirm(message);
    }

    const { confirm: showConfirm } = await import("@tauri-apps/plugin-dialog");
    return await showConfirm(message, options);
  },
};

/**
 * Shell Operations (Tauri v2)
 */
export const shell = {
  /**
   * Open URL in default browser
   */
  open: async (url) => {
    if (!isTauri()) {
      window.open(url, "_blank");
      return;
    }

    const { open } = await import("@tauri-apps/plugin-shell");
    return await open(url);
  },
};

/**
 * Clipboard Operations (Tauri v2)
 */
export const clipboard = {
  /**
   * Write text to clipboard
   */
  writeText: async (text) => {
    if (!isTauri()) {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      } else {
        console.warn("Clipboard API not available");
      }
      return;
    }

    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    return await writeText(text);
  },

  /**
   * Read text from clipboard
   */
  readText: async () => {
    if (!isTauri()) {
      if (navigator.clipboard) {
        return await navigator.clipboard.readText();
      } else {
        console.warn("Clipboard API not available");
        return "";
      }
    }

    const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
    return await readText();
  },
};

/**
 * Notifications (Tauri v2)
 */
export const notifications = {
  /**
   * Send a notification
   */
  send: async (title, body) => {
    if (!isTauri()) {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(title, { body });
      }
      return;
    }

    const { sendNotification } = await import("@tauri-apps/plugin-notification");
    return await sendNotification({ title, body });
  },

  /**
   * Request notification permission
   */
  requestPermission: async () => {
    if (!isTauri()) {
      if ("Notification" in window) {
        return await Notification.requestPermission();
      }
      return "denied";
    }

    const { isPermissionGranted, requestPermission } = await import("@tauri-apps/plugin-notification");
    let permission = await isPermissionGranted();
    if (!permission) {
      permission = await requestPermission();
    }
    return permission ? "granted" : "denied";
  },
};

// Default export for convenience
export default {
  isTauri,
  fileSystem,
  dialog,
  shell,
  clipboard,
  notifications,
};