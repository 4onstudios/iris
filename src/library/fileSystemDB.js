const DB_NAME = "CodeEditorFS";
const DB_VERSION = 3; // Increment version for diff storage
const DIR_STORE = "directoryHandles";
const FILE_STORE = "fileHandles";
const DIFF_STORE = "diffChanges";

// Initialize IndexedDB
const initDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      // Create directory store if it doesn't exist
      if (!db.objectStoreNames.contains(DIR_STORE)) {
        db.createObjectStore(DIR_STORE, { keyPath: "id" });
      }

      // Create file handles store if it doesn't exist
      if (!db.objectStoreNames.contains(FILE_STORE)) {
        db.createObjectStore(FILE_STORE, { keyPath: "path" });
      }

      // Create diff changes store if it doesn't exist
      if (!db.objectStoreNames.contains(DIFF_STORE)) {
        db.createObjectStore(DIFF_STORE, { keyPath: "filePath" });
      }
    };
  });
};

// Save directory handle to IndexedDB
export const saveDirectoryHandle = async (directoryHandle) => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIR_STORE], "readwrite");
    const store = transaction.objectStore(DIR_STORE);

    await store.put({
      id: "rootDirectory",
      handle: directoryHandle,
      name: directoryHandle.name,
      timestamp: Date.now(),
    });

    console.log("Directory handle saved to IndexedDB");
  } catch (err) {
    console.error("Error saving directory handle:", err);
  }
};

// Load directory handle from IndexedDB
export const loadDirectoryHandle = async () => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIR_STORE], "readonly");
    const store = transaction.objectStore(DIR_STORE);

    return new Promise((resolve, reject) => {
      const request = store.get("rootDirectory");
      request.onsuccess = () => resolve(request.result?.handle);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("Error loading directory handle:", err);
    return null;
  }
};

// Save a file handle to IndexedDB
export const saveFileHandle = async (path, fileHandle) => {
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

    await store.put({
      path: path,
      handle: fileHandle,
      timestamp: Date.now(),
    });

    console.log("✅ Saved file handle:", path);
  } catch (err) {
    console.error("Error saving file handle:", path, err);
  }
};

// Load a file handle from IndexedDB
export const loadFileHandle = async (path) => {
  try {
    const db = await initDB();
    const transaction = db.transaction([FILE_STORE], "readonly");
    const store = transaction.objectStore(FILE_STORE);

    return new Promise((resolve, reject) => {
      const request = store.get(path);
      request.onsuccess = () => resolve(request.result?.handle);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("Error loading file handle:", err);
    return null;
  }
};

// Load all file handles from IndexedDB
export const loadAllFileHandles = async () => {
  try {
    const db = await initDB();
    const transaction = db.transaction([FILE_STORE], "readonly");
    const store = transaction.objectStore(FILE_STORE);

    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => {
        const handles = {};
        request.result.forEach((item) => {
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

// Save open tabs to localStorage (without handles)
export const saveOpenTabs = (tabs, activeTab) => {
  // Strip handles before saving
  const tabsToSave = tabs.map((tab) => ({
    name: tab.name,
    path: tab.path,
    type: tab.type,
    isDiff: tab.isDiff || false, // Preserve diff tab indicator
  }));

  localStorage.setItem("openTabs", JSON.stringify(tabsToSave));
  localStorage.setItem("activeTab", activeTab);
};

// Load open tabs from localStorage
export const loadOpenTabs = () => {
  const tabs = localStorage.getItem("openTabs");
  const activeTab = localStorage.getItem("activeTab");
  return {
    openTabs: tabs ? JSON.parse(tabs) : [],
    activeTab: activeTab || null,
  };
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
    await new Promise((resolve, reject) => {
      const request = dirTransaction.objectStore(DIR_STORE).clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    // Clear file handles
    const fileTransaction = db.transaction([FILE_STORE], "readwrite");
    await new Promise((resolve, reject) => {
      const request = fileTransaction.objectStore(FILE_STORE).clear();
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

// ========== DIFF STORAGE FUNCTIONS ==========

// Save diff changes to IndexedDB (like VSCode working tree changes)
export const saveDiffChange = async (diffData) => {
  const {
    filePath,
    originalContent,
    modifiedContent,
    diffContent,
    linesAdded,
    linesRemoved,
  } = diffData;

  if (!filePath) {
    console.warn("⚠️ Cannot save diff: no filePath");
    return;
  }

  try {
    const db = await initDB();
    const transaction = db.transaction([DIFF_STORE], "readwrite");
    const store = transaction.objectStore(DIFF_STORE);

    await store.put({
      filePath,
      originalContent,
      modifiedContent,
      diffContent,
      linesAdded,
      linesRemoved,
      timestamp: Date.now(),
    });

    console.log("✅ Saved diff change:", filePath);
  } catch (err) {
    console.error("❌ Error saving diff change:", err);
  }
};

// Load diff change for a specific file
export const loadDiffChange = async (filePath) => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIFF_STORE], "readonly");
    const store = transaction.objectStore(DIFF_STORE);

    return new Promise((resolve, reject) => {
      const request = store.get(filePath);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("❌ Error loading diff change:", err);
    return null;
  }
};

// Load all diff changes
export const loadAllDiffChanges = async () => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIFF_STORE], "readonly");
    const store = transaction.objectStore(DIFF_STORE);

    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => {
        console.log("📂 Loaded", request.result.length, "diff changes");
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("❌ Error loading diff changes:", err);
    return [];
  }
};

// Delete diff change when accepted or discarded
export const deleteDiffChange = async (filePath) => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIFF_STORE], "readwrite");
    const store = transaction.objectStore(DIFF_STORE);

    return new Promise((resolve, reject) => {
      const request = store.delete(filePath);
      request.onsuccess = () => {
        console.log("🗑️ Deleted diff change:", filePath);
        resolve(true);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("❌ Error deleting diff change:", err);
    return false;
  }
};

// Clear all diff changes
export const clearAllDiffChanges = async () => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIFF_STORE], "readwrite");
    const store = transaction.objectStore(DIFF_STORE);

    return new Promise((resolve, reject) => {
      const request = store.clear();
      request.onsuccess = () => {
        console.log("🧹 All diff changes cleared");
        resolve(true);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error("❌ Error clearing diff changes:", err);
    return false;
  }
};
