/**
 * Unified File Operations for Desktop (Tauri) and Web
 * Provides a single API for file reading/writing across platforms
 */

import { isTauri } from "./tauri";
import { saveFileHandle } from "./fileSystemDB";
import { tauriImport } from "./tauriImport";
import {
  agentHeaders,
  initDesktopConnection,
  resolveApiUrl,
} from "./agentApi";

type TauriFileHandle = {
  isTauri: true;
  path: string;
};

type WritableStreamLike = {
  // eslint-disable-next-line no-unused-vars
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
};

type BrowserFileHandle = {
  getFile?: () => Promise<File>;
  createWritable?: () => Promise<WritableStreamLike>;
  // eslint-disable-next-line no-unused-vars
  queryPermission?: (opts: { mode: "readwrite" }) => Promise<PermissionState>;
  // eslint-disable-next-line no-unused-vars
  requestPermission?: (opts: { mode: "readwrite" }) => Promise<PermissionState>;
};

type FileHandleLike = TauriFileHandle | BrowserFileHandle | File;

type FileMetadata = {
  name: string;
  size: number;
  lastModified: number;
  isReadOnly: boolean;
};

const isTauriHandle = (fileHandle: FileHandleLike): fileHandle is TauriFileHandle => {
  return (
    typeof fileHandle === "object" &&
    fileHandle !== null &&
    "isTauri" in fileHandle &&
    (fileHandle as TauriFileHandle).isTauri === true &&
    "path" in fileHandle &&
    typeof (fileHandle as TauriFileHandle).path === "string"
  );
};

const hasGetFile = (fileHandle: FileHandleLike): fileHandle is Required<Pick<BrowserFileHandle, "getFile">> => {
  return (
    typeof fileHandle === "object" &&
    fileHandle !== null &&
    "getFile" in fileHandle &&
    typeof (fileHandle as BrowserFileHandle).getFile === "function"
  );
};

const hasCreateWritable = (
  fileHandle: FileHandleLike,
): fileHandle is Required<
  Pick<BrowserFileHandle, "createWritable" | "queryPermission" | "requestPermission">
> => {
  return (
    typeof fileHandle === "object" &&
    fileHandle !== null &&
    "createWritable" in fileHandle &&
    typeof (fileHandle as BrowserFileHandle).createWritable === "function" &&
    "queryPermission" in fileHandle &&
    typeof (fileHandle as BrowserFileHandle).queryPermission === "function" &&
    "requestPermission" in fileHandle &&
    typeof (fileHandle as BrowserFileHandle).requestPermission === "function"
  );
};

const isFileObject = (fileHandle: FileHandleLike): fileHandle is File => {
  return typeof File !== "undefined" && fileHandle instanceof File;
};

const getErrorMessage = (err: unknown): string => {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
};

/**
 * Check if file system access is available
 */
export const hasFileSystemAccess = () => {
  if (isTauri()) return true;
  return "showOpenFilePicker" in window;
};

/**
 * Read file content
 * @param {Object} fileHandle - File handle (Tauri path or Web FileSystemFileHandle)
 * @returns {Promise<string>} File content
 */
export const readFileContent = async (fileHandle: FileHandleLike): Promise<string> => {
  if (!fileHandle) {
    throw new Error("No file handle provided");
  }

  // Tauri mode
  if (isTauri() && isTauriHandle(fileHandle)) {
    const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
    return await readTextFile(fileHandle.path);
  }

  // Web mode - File System Access API
  if (hasGetFile(fileHandle)) {
    const file = await fileHandle.getFile();
    return await file.text();
  }

  // File-backed tabs (e.g. dropped/uploaded files)
  if (isFileObject(fileHandle)) {
    return await fileHandle.text();
  }

  throw new Error("Invalid file handle type");
};

/**
 * Write file content
 * @param {Object} fileHandle - File handle (Tauri path or Web FileSystemFileHandle)
 * @param {string} content - Content to write
 * @param {string} filePath - Optional file path for caching
 * @returns {Promise<void>}
 */
export const writeFileContent = async (
  fileHandle: FileHandleLike,
  content: string,
  filePath: string | null = null,
): Promise<void> => {
  if (!fileHandle) {
    throw new Error("No file handle provided");
  }

  // Tauri mode
  if (isTauri() && isTauriHandle(fileHandle)) {
    const { writeTextFile } = await tauriImport("@tauri-apps/api/fs");

    // CRITICAL LOGGING: Verify what we're writing where
    console.log("💾 [Tauri] WRITE OPERATION:");
    console.log(`   Target path: ${fileHandle.path}`);
    console.log(`   Content length: ${content.length} chars`);
    console.log(`   First 100 chars: ${content.substring(0, 100)}`);
    console.log(
      `   Last 100 chars: ${content.substring(content.length - 100)}`
    );

    await writeTextFile(fileHandle.path, content);
    console.log("✅ [Tauri] File saved:", fileHandle.path);

    return;
  }

  // Web mode - File System Access API
  if (hasCreateWritable(fileHandle)) {
    // Check permissions
    const opts: { mode: "readwrite" } = { mode: "readwrite" };
    let permission = await fileHandle.queryPermission(opts);

    if (permission !== "granted") {
      permission = await fileHandle.requestPermission(opts);
      if (permission !== "granted") {
        throw new Error("Permission denied to save file");
      }
    }

    // Write file
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();

    // Cache file handle in IndexedDB
    if (filePath) {
      await saveFileHandle(filePath, fileHandle as FileSystemFileHandle);
    }

    console.log("✅ [Web] File saved:", filePath || "unnamed");
    return;
  }

  // Unsupported mode
  throw new Error(
    "File handle does not support writing. Please re-open the folder using \"Open Folder\"."
  );
};

/**
 * Check if a file is modified (compare content with disk)
 * @param {Object} fileHandle - File handle
 * @param {string} currentContent - Current editor content
 * @returns {Promise<boolean>} True if modified
 */
export const isFileModified = async (
  fileHandle: FileHandleLike,
  currentContent: string,
): Promise<boolean> => {
  try {
    const diskContent = await readFileContent(fileHandle);
    return diskContent !== currentContent;
  } catch (err) {
    console.warn("Could not check file modification status:", err);
    return false;
  }
};

/**
 * Get file metadata
 * @param {Object} fileHandle - File handle
 * @returns {Promise<Object>} File metadata (name, size, lastModified)
 */
export const getFileMetadata = async (fileHandle: FileHandleLike): Promise<FileMetadata> => {
  if (isTauri() && isTauriHandle(fileHandle)) {
    const { metadata } = await tauriImport("@tauri-apps/api/fs");
    const meta = await metadata(fileHandle.path);
    return {
      name: fileHandle.path.split("/").pop() || fileHandle.path,
      size: meta.size,
      lastModified: meta.modifiedAt || Date.now(),
      isReadOnly: meta.readonly || false,
    };
  }

  // Web mode
  if (hasGetFile(fileHandle)) {
    const file = await fileHandle.getFile();
    return {
      name: file.name,
      size: file.size,
      lastModified: file.lastModified,
      isReadOnly: false,
    };
  }

  if (isFileObject(fileHandle)) {
    return {
      name: fileHandle.name,
      size: fileHandle.size,
      lastModified: fileHandle.lastModified,
      isReadOnly: true,
    };
  }

  throw new Error("Invalid file handle type");
};

/**
 * Auto-save file with debouncing
 * Returns a debounced save function
 */
export const createAutoSave = (
  fileHandle: FileHandleLike,
  filePath: string | null,
  options: {
    delay?: number;
    // eslint-disable-next-line no-unused-vars
    onSave?: ((filePath: string | null) => void) | null;
    // eslint-disable-next-line no-unused-vars
    onError?: ((error: unknown) => void) | null;
  } = {},
) => {
  const { delay = 2000, onSave = null, onError = null } = options;

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let lastContent: string | null = null;

  return async (content: string): Promise<void> => {
    // Clear previous timeout
    if (timeoutId) {
      clearTimeout(timeoutId);
    }

    // Skip if content hasn't changed
    if (content === lastContent) {
      return;
    }

    lastContent = content;

    // Debounce the save
    timeoutId = setTimeout(async () => {
      try {
        await writeFileContent(fileHandle, content, filePath);
        if (onSave) {
          onSave(filePath);
        }
      } catch (err) {
        console.error("Auto-save failed:", err);
        if (onError) {
          onError(err);
        }
      }
    }, delay);
  };
};

/**
 * Save file with user feedback
 * @param {Object} fileHandle - File handle
 * @param {string} content - Content to save
 * @param {string} filePath - File path
 * @returns {Promise<Object>} Result object with success status and message
 */
export const saveFileWithFeedback = async (
  fileHandle: FileHandleLike,
  content: string,
  filePath: string,
): Promise<{ success: boolean; message: string; path?: string; error?: unknown }> => {
  try {
    if (!fileHandle) {
      return {
        success: false,
        message: "No file open or file system access not available",
      };
    }

    await writeFileContent(fileHandle, content, filePath);

    return {
      success: true,
      message: "File saved successfully",
      path: filePath,
    };
  } catch (err: unknown) {
    return {
      success: false,
      message: getErrorMessage(err),
      error: err,
    };
  }
};

/**
 * Check if we can write to the file
 * @param {Object} fileHandle - File handle
 * @returns {Promise<boolean>} True if writable
 */
/**
 * Write a file via the Iris server API — works regardless of whether the
 * browser has a file-system handle for the file (e.g. agent-created files).
 */
export const writeFileViaServer = async (
  filePath: string,
  content: string,
  workspaceRoot?: string,
): Promise<{ success: boolean; message?: string }> => {
  const tryWrite = async (root?: string) => {
    await initDesktopConnection();
    const desktopHeaders = agentHeaders();
    const desktopToken = desktopHeaders["X-Desktop-Token"];
    if (!desktopToken) {
      return {
        success: false,
        message: "Desktop auth token unavailable",
      } as const;
    }

    const body: Record<string, string> = { filePath, content };
    if (root) body.workspaceRoot = root;

    const res = await fetch(resolveApiUrl("/api/agent/write-file"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...desktopHeaders,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return {
        success: false,
        message: data.error || `HTTP ${res.status}`,
      } as const;
    }

    return { success: true } as const;
  };

  try {
    const firstAttempt = await tryWrite(workspaceRoot);
    if (firstAttempt.success || !workspaceRoot) {
      return firstAttempt;
    }

    // Retry once without workspaceRoot in case the provided root is virtual
    // (for example /workspace/* in browser mode) and the server cwd is valid.
    return await tryWrite(undefined);
  } catch (err: any) {
    return { success: false, message: err?.message || "Network error" };
  }
};

/**
 * Delete a file via the Iris server API.
 */
export const deleteFileViaServer = async (
  filePath: string,
  workspaceRoot?: string,
): Promise<{ success: boolean; message?: string }> => {
  const tryDelete = async (root?: string) => {
    await initDesktopConnection();
    const desktopHeaders = agentHeaders();
    const desktopToken = desktopHeaders["X-Desktop-Token"];
    if (!desktopToken) {
      return {
        success: false,
        message: "Desktop auth token unavailable",
      } as const;
    }

    const body: Record<string, string> = { filePath };
    if (root) body.workspaceRoot = root;

    const res = await fetch(resolveApiUrl("/api/agent/delete-file"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...desktopHeaders,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return {
        success: false,
        message: data.error || `HTTP ${res.status}`,
      } as const;
    }

    return { success: true } as const;
  };

  try {
    const firstAttempt = await tryDelete(workspaceRoot);
    if (firstAttempt.success || !workspaceRoot) {
      return firstAttempt;
    }

    return await tryDelete(undefined);
  } catch (err: any) {
    return { success: false, message: err?.message || "Network error" };
  }
};

export const isFileWritable = async (fileHandle: FileHandleLike): Promise<boolean> => {
  if (!fileHandle) return false;

  // Tauri - always writable if we have permissions
  if (isTauri() && isTauriHandle(fileHandle)) {
    return true;
  }

  // Web - check if it's a proper FileSystemFileHandle
  if (hasCreateWritable(fileHandle)) {
    try {
      const opts: { mode: "readwrite" } = { mode: "readwrite" };
      const permission = await fileHandle.queryPermission(opts);
      return permission === "granted" || permission === "prompt";
    } catch (err: unknown) {
      return false;
    }
  }

  // Unsupported handles can't be written to
  return false;
};
