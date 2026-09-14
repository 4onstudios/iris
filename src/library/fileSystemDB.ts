import { isTauri } from "./tauri";

const DB_NAME = "CodeEditorFS";
const DB_VERSION = 4;
const DIR_STORE = "directoryHandles";
const FILE_STORE = "fileHandles";
const EXTENSION_STATUS_STORE = "extensionStatuses";
// NOTE: DIFF_STORE removed - diffs are now transient (session-only)

type StoredDirectoryHandle = {
  id: string;
  handle: FileSystemDirectoryHandle;
  name: string;
  timestamp: number;
};

type StoredFileHandle = {
  path: string;
  handle: FileSystemFileHandle;
  timestamp: number;
};

type PersistedTab = {
  name: string;
  path: string;
  type: string;
  isDiff: boolean;
};

type OpenTabsState = {
  openTabs: PersistedTab[];
  activeTab: string | null;
};

type StoredExtensionStatus = {
  id: string;
  status: "Installed" | "Available";
  timestamp: number;
};

// Initialize IndexedDB
const initDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // Create directory store if it doesn't exist
      if (!db.objectStoreNames.contains(DIR_STORE)) {
        db.createObjectStore(DIR_STORE, { keyPath: "id" });
      }

      // Create file handles store if it doesn't exist
      if (!db.objectStoreNames.contains(FILE_STORE)) {
        db.createObjectStore(FILE_STORE, { keyPath: "path" });
      }

      // Persist extension install status overrides.
      if (!db.objectStoreNames.contains(EXTENSION_STATUS_STORE)) {
        db.createObjectStore(EXTENSION_STATUS_STORE, { keyPath: "id" });
      }

      // NOTE: diffChanges store is legacy - no longer used
      // Diffs are session-only and not persisted
    };
  });
};

const waitForRequest = <T = unknown>(request: IDBRequest<T>): Promise<T> => {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

const waitForTransactionComplete = (
  transaction: IDBTransaction,
): Promise<void> => {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
};

// Save directory handle to IndexedDB
export const saveDirectoryHandle = async (
  directoryHandle: FileSystemDirectoryHandle
) => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIR_STORE], "readwrite");
    const store = transaction.objectStore(DIR_STORE);

    await waitForRequest(
      store.put({
      id: "rootDirectory",
      handle: directoryHandle,
      name: directoryHandle.name,
      timestamp: Date.now(),
      }),
    );
    await waitForTransactionComplete(transaction);

    console.log("Directory handle saved to IndexedDB");
  } catch (err) {
    console.error("Error saving directory handle:", err);
  }
};

// Load directory handle from IndexedDB
export const loadDirectoryHandle = async (): Promise<FileSystemDirectoryHandle | null> => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIR_STORE], "readonly");
    const store = transaction.objectStore(DIR_STORE);

    return new Promise((resolve, reject) => {
      const request = store.get("rootDirectory");
      request.onsuccess = () =>
        resolve(
          (request.result as StoredDirectoryHandle | undefined)?.handle ?? null
        );
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("Error loading directory handle:", err);
    return null;
  }
};

// Save a file handle to IndexedDB
export const saveFileHandle = async (
  path: string,
  fileHandle: FileSystemFileHandle
) => {
  // Validate inputs
  if (!path || typeof path !== "string") {
    console.warn("⚠️ Invalid path for saveFileHandle:", path);
    return;
  }

  if (!fileHandle) {
    console.warn("⚠️ Invalid fileHandle for saveFileHandle");
    return;
  }

  try {
    const db = await initDB();
    const transaction = db.transaction([FILE_STORE], "readwrite");
    const store = transaction.objectStore(FILE_STORE);

    await waitForRequest(
      store.put({
      path: path,
      handle: fileHandle,
      timestamp: Date.now(),
      }),
    );
    await waitForTransactionComplete(transaction);

    console.log("✅ Saved file handle:", path);
  } catch (err) {
    console.error("Error saving file handle:", path, err);
  }
};

// Load a file handle from IndexedDB
export const loadFileHandle = async (
  path: string
): Promise<FileSystemFileHandle | null> => {
  try {
    const db = await initDB();
    const transaction = db.transaction([FILE_STORE], "readonly");
    const store = transaction.objectStore(FILE_STORE);

    return new Promise((resolve, reject) => {
      const request = store.get(path);
      request.onsuccess = () => resolve((request.result as StoredFileHandle | undefined)?.handle ?? null);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("Error loading file handle:", err);
    return null;
  }
};

// Load all file handles from IndexedDB
export const loadAllFileHandles = async (): Promise<
  Record<string, FileSystemFileHandle>
> => {
  try {
    const db = await initDB();
    const transaction = db.transaction([FILE_STORE], "readonly");
    const store = transaction.objectStore(FILE_STORE);

    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => {
        const handles: Record<string, FileSystemFileHandle> = {};
        (request.result as StoredFileHandle[]).forEach((item) => {
          if (item.path && item.handle) {
            handles[item.path] = item.handle;
          }
        });
        console.log("📂 Loaded", Object.keys(handles).length, "file handles");
        resolve(handles);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("Error loading file handles:", err);
    return {};
  }
};

export const saveExtensionStatus = async (
  extensionId: string,
  status: "Installed" | "Available"
) => {
  if (!extensionId || typeof extensionId !== "string") {
    console.warn("⚠️ Invalid extension id for saveExtensionStatus:", extensionId);
    return;
  }

  try {
    const db = await initDB();
    const transaction = db.transaction([EXTENSION_STATUS_STORE], "readwrite");
    const store = transaction.objectStore(EXTENSION_STATUS_STORE);

    await waitForRequest(
      store.put({
      id: extensionId,
      status,
      timestamp: Date.now(),
      }),
    );
    await waitForTransactionComplete(transaction);
  } catch (err) {
    console.error("Error saving extension status:", extensionId, err);
  }
};

export const loadExtensionStatuses = async (): Promise<
  Record<string, "Installed" | "Available">
> => {
  try {
    const db = await initDB();
    const transaction = db.transaction([EXTENSION_STATUS_STORE], "readonly");
    const store = transaction.objectStore(EXTENSION_STATUS_STORE);

    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => {
        const statuses: Record<string, "Installed" | "Available"> = {};
        (request.result as StoredExtensionStatus[]).forEach((item) => {
          if (!item?.id) {
            return;
          }

          statuses[item.id] = item.status === "Installed" ? "Installed" : "Available";
        });

        resolve(statuses);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("Error loading extension statuses:", err);
    return {};
  }
};

// Save open tabs to localStorage (without handles)
// For desktop (Tauri): uses per-window keys if windowId is provided
// For web: always uses global keys (windowId is ignored/not used)
export const saveOpenTabs = (
  tabs: Array<{ name: string; path: string; type: string; isDiff?: boolean }>,
  activeTab: string | null,
  windowId?: string
) => {
  // Strip handles before saving
  const tabsToSave = tabs.map((tab) => ({
    name: tab.name,
    path: tab.path,
    type: tab.type,
    isDiff: tab.isDiff || false, // Preserve diff tab indicator
  }));

  // Only use per-window keys in Tauri mode; web always uses global keys
  const tabsKey = (isTauri() && windowId) ? `openTabs_${windowId}` : "openTabs";
  const activeKey = (isTauri() && windowId) ? `activeTab_${windowId}` : "activeTab";

  try {
    localStorage.setItem(tabsKey, JSON.stringify(tabsToSave));
    localStorage.setItem(activeKey, activeTab);
  } catch (err) {
    console.error("Error saving open tabs to localStorage:", err);
  }
};

// Load open tabs from localStorage
// For desktop (Tauri): loads per-window keys if windowId is provided
// For web: always loads global keys (windowId is ignored/not used)
export const loadOpenTabs = (windowId?: string): OpenTabsState => {
  // Only use per-window keys in Tauri mode; web always uses global keys
  const tabsKey = (isTauri() && windowId) ? `openTabs_${windowId}` : "openTabs";
  const activeKey = (isTauri() && windowId) ? `activeTab_${windowId}` : "activeTab";

  const tabs = localStorage.getItem(tabsKey);
  const activeTab = localStorage.getItem(activeKey);
  return {
    openTabs: tabs ? (JSON.parse(tabs) as PersistedTab[]) : [],
    activeTab: activeTab || null,
  };
};

// Clear open tabs state
// For desktop (Tauri): clears per-window keys if windowId is provided
// For web: always clears global keys (windowId is ignored/not used)
export const clearOpenTabsState = (windowId?: string) => {
  // Only use per-window keys in Tauri mode; web always uses global keys
  const tabsKey = (isTauri() && windowId) ? `openTabs_${windowId}` : "openTabs";
  const activeKey = (isTauri() && windowId) ? `activeTab_${windowId}` : "activeTab";

  localStorage.removeItem(tabsKey);
  localStorage.removeItem(activeKey);
};

// Clear only file handles (keep directory)
export const clearFileHandles = async () => {
  try {
    const db = await initDB();
    const transaction = db.transaction([FILE_STORE], "readwrite");
    const store = transaction.objectStore(FILE_STORE);

    return new Promise((resolve, reject) => {
      const request = store.clear();
      request.onsuccess = () => {
        console.log("🧹 File handles cleared");
        resolve(true);
      };
      request.onerror = () => {
        console.error("Error clearing file handles");
        reject(request.error);
      };
    });
  } catch (err) {
    console.error("Error clearing file handles:", err);
    return false;
  }
};

// Clear ALL persisted data (directory + files + tabs)
export const clearPersistedData = async () => {
  try {
    // Clear localStorage
    localStorage.removeItem("openTabs");
    localStorage.removeItem("activeTab");
    console.log("🧹 Cleared localStorage");

    // Clear IndexedDB
    const db = await initDB();

    // Clear directory
    const dirTransaction = db.transaction([DIR_STORE], "readwrite");
    await new Promise<void>((resolve, reject) => {
      const request = dirTransaction.objectStore(DIR_STORE).clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    // Clear file handles
    const fileTransaction = db.transaction([FILE_STORE], "readwrite");
    await new Promise<void>((resolve, reject) => {
      const request = fileTransaction.objectStore(FILE_STORE).clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    // Clear extension statuses
    const extensionStatusTransaction = db.transaction([EXTENSION_STATUS_STORE], "readwrite");
    await new Promise<void>((resolve, reject) => {
      const request = extensionStatusTransaction.objectStore(EXTENSION_STATUS_STORE).clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    console.log("✅ All persisted data cleared");
    return true;
  } catch (err) {
    console.error("❌ Error clearing persisted data:", err);
    return false;
  }
};

// NOTE: Diff storage has been intentionally removed.
// Diffs are now transient (session-only) and not persisted to IndexedDB.
// This follows VS Code behavior where working tree changes are session-only.
