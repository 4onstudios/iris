/**
 * Tauri Integration Utilities (v1)
 */
import { tauriImport } from "./tauriImport";

export const isTauri = () => {
  return window.__TAURI__ !== undefined;
};

/**
 * File System Operations (Tauri v1)
 */
export const fileSystem = {
  readFile: async (path) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }
    const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
    return await readTextFile(path);
  },

  writeFile: async (path, content) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }
    const { writeTextFile } = await tauriImport("@tauri-apps/api/fs");
    return await writeTextFile(path, content);
  },

  readDir: async (path, options = {}) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }
    const { readDir } = await tauriImport("@tauri-apps/api/fs");
    return await readDir(path, options);
  },

  exists: async (path) => {
    if (!isTauri()) return false;
    const { exists } = await tauriImport("@tauri-apps/api/fs");
    return await exists(path);
  },

  mkdir: async (path, options = {}) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }
    const { createDir } = await tauriImport("@tauri-apps/api/fs");
    return await createDir(path, options);
  },

  remove: async (path, options = {}) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }
    const { removeFile, removeDir } = await tauriImport("@tauri-apps/api/fs");
    return options.recursive
      ? await removeDir(path, options)
      : await removeFile(path);
  },

  rename: async (oldPath, newPath) => {
    if (!isTauri()) {
      throw new Error("File system operations only available in desktop app");
    }
    const { renameFile } = await tauriImport("@tauri-apps/api/fs");
    return await renameFile(oldPath, newPath);
  },
};

/**
 * Dialog Operations (Tauri v1)
 */
export const dialog = {
  open: async (options = {}) => {
    if (!isTauri()) {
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
    const { open } = await tauriImport("@tauri-apps/api/dialog");
    return await open(options);
  },

  save: async (options = {}) => {
    if (!isTauri()) {
      throw new Error("Save dialog only available in desktop app");
    }
    const { save } = await tauriImport("@tauri-apps/api/dialog");
    return await save(options);
  },

  message: async (message, options = {}) => {
    if (!isTauri()) {
      alert(message);
      return;
    }
    const { message: showMessage } = await tauriImport(
      "@tauri-apps/api/dialog",
    );
    return await showMessage(message, options);
  },

  confirm: async (message, options = {}) => {
    if (!isTauri()) {
      return confirm(message);
    }
    const { confirm: showConfirm } = await tauriImport(
      "@tauri-apps/api/dialog",
    );
    return await showConfirm(message, options);
  },
};

/**
 * Shell Operations (Tauri v1)
 */
export const shell = {
  open: async (url) => {
    if (!isTauri()) {
      window.open(url, "_blank");
      return;
    }
    const { open } = await tauriImport("@tauri-apps/api/shell");
    return await open(url);
  },
};

/**
 * Clipboard Operations (Tauri v1)
 */
export const clipboard = {
  writeText: async (text) => {
    if (!isTauri()) {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        throw new Error(
          "Clipboard write is unavailable in this browser context",
        );
      }

      await navigator.clipboard.writeText(text);
      return true;
    }
    const { writeText } = await tauriImport("@tauri-apps/api/clipboard");
    await writeText(text);
    return true;
  },

  readText: async () => {
    if (!isTauri()) {
      if (navigator.clipboard) {
        return await navigator.clipboard.readText();
      }
      return "";
    }
    const { readText } = await tauriImport("@tauri-apps/api/clipboard");
    return await readText();
  },
};

/**
 * Notifications (Tauri v1)
 */
export const notifications = {
  send: async (title, body) => {
    if (!isTauri()) {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(title, { body });
      }
      return;
    }
    const { sendNotification } = await tauriImport(
      "@tauri-apps/api/notification",
    );
    return await sendNotification({ title, body });
  },

  requestPermission: async () => {
    if (!isTauri()) {
      if ("Notification" in window) {
        return await Notification.requestPermission();
      }
      return "denied";
    }
    const { isPermissionGranted, requestPermission } = await tauriImport(
      "@tauri-apps/api/notification",
    );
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
  dialog,
  shell,
  clipboard,
  notifications,
};
