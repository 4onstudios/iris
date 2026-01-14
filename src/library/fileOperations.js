/**
 * Unified File Operations for Desktop (Tauri) and Web
 * Provides a single API for file reading/writing across platforms
 */

import { isTauri, fileSystem as tauriFileSystem } from "./tauri.js";
import { saveFileHandle, loadFileHandle } from "./fileSystemDB.js";
import { tauriImport } from "./tauriImport.js";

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
export const readFileContent = async (fileHandle) => {
  if (!fileHandle) {
    throw new Error("No file handle provided");
  }

  // Tauri mode
  if (isTauri() && fileHandle.isTauri) {
    const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
    return await readTextFile(fileHandle.path);
  }

  // Web mode - File System Access API
  if (fileHandle.getFile) {
    const file = await fileHandle.getFile();
    return await file.text();
  }

  // Legacy File object (fallback)
  if (fileHandle instanceof File) {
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
  fileHandle,
  content,
  filePath = null
) => {
  if (!fileHandle) {
    throw new Error("No file handle provided");
  }

  // Tauri mode
  if (isTauri() && fileHandle.isTauri) {
    const { writeTextFile } = await tauriImport("@tauri-apps/api/fs");

    // CRITICAL LOGGING: Verify what we're writing where
    console.log(`💾 [Tauri] WRITE OPERATION:`);
    console.log(`   Target path: ${fileHandle.path}`);
    console.log(`   Content length: ${content.length} chars`);
    console.log(`   First 100 chars: ${content.substring(0, 100)}`);
    console.log(
      `   Last 100 chars: ${content.substring(content.length - 100)}`
    );

    await writeTextFile(fileHandle.path, content);
    console.log("✅ [Tauri] File saved:", fileHandle.path);

    // Verify the write by reading back
    const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
    const readBack = await readTextFile(fileHandle.path);
    console.log(`✅ [Tauri] VERIFICATION:`);
    console.log(`   Read back length: ${readBack.length} chars`);
    console.log(
      `   Matches written: ${
        readBack === content ? "✅ YES" : "❌ NO - CORRUPTION!"
      }`
    );
    if (readBack !== content) {
      console.error(`🚨 WRITE VERIFICATION FAILED!`);
      console.error(`   Expected first 100: ${content.substring(0, 100)}`);
      console.error(
        `   Actually read first 100: ${readBack.substring(0, 100)}`
      );
    }

    return;
  }

  // Web mode - File System Access API
  if (fileHandle.createWritable) {
    // Check permissions
    const opts = { mode: "readwrite" };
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
      await saveFileHandle(filePath, fileHandle);
    }

    console.log("✅ [Web] File saved:", filePath || "unnamed");
    return;
  }

  // Legacy/unsupported mode
  throw new Error(
    'File handle does not support writing. Please re-open the folder using "Open Folder".'
  );
};

/**
 * Check if a file is modified (compare content with disk)
 * @param {Object} fileHandle - File handle
 * @param {string} currentContent - Current editor content
 * @returns {Promise<boolean>} True if modified
 */
export const isFileModified = async (fileHandle, currentContent) => {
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
export const getFileMetadata = async (fileHandle) => {
  if (isTauri() && fileHandle.isTauri) {
    const { metadata } = await tauriImport("@tauri-apps/api/fs");
    const meta = await metadata(fileHandle.path);
    return {
      name: fileHandle.path.split("/").pop(),
      size: meta.size,
      lastModified: meta.modifiedAt || Date.now(),
      isReadOnly: meta.readonly || false,
    };
  }

  // Web mode
  if (fileHandle.getFile) {
    const file = await fileHandle.getFile();
    return {
      name: file.name,
      size: file.size,
      lastModified: file.lastModified,
      isReadOnly: false,
    };
  }

  throw new Error("Invalid file handle type");
};

/**
 * Auto-save file with debouncing
 * Returns a debounced save function
 */
export const createAutoSave = (fileHandle, filePath, options = {}) => {
  const { delay = 2000, onSave = null, onError = null } = options;

  let timeoutId = null;
  let lastContent = null;

  return async (content) => {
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
export const saveFileWithFeedback = async (fileHandle, content, filePath) => {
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
  } catch (err) {
    return {
      success: false,
      message: err.message,
      error: err,
    };
  }
};

/**
 * Check if we can write to the file
 * @param {Object} fileHandle - File handle
 * @returns {Promise<boolean>} True if writable
 */
export const isFileWritable = async (fileHandle) => {
  if (!fileHandle) return false;

  // Tauri - always writable if we have permissions
  if (isTauri() && fileHandle.isTauri) {
    return true;
  }

  // Web - check if it's a proper FileSystemFileHandle
  if (fileHandle.createWritable) {
    try {
      const opts = { mode: "readwrite" };
      const permission = await fileHandle.queryPermission(opts);
      return permission === "granted" || permission === "prompt";
    } catch (err) {
      return false;
    }
  }

  // Legacy File objects can't be written to
  return false;
};
