const DB_NAME = 'CodeEditorFS';
const DB_VERSION = 1;
const DIR_STORE = 'directoryHandles';
const FILE_STORE = 'fileHandles';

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
        db.createObjectStore(DIR_STORE, { keyPath: 'id' });
      }

      // Create file handles store if it doesn't exist
      if (!db.objectStoreNames.contains(FILE_STORE)) {
        db.createObjectStore(FILE_STORE, { keyPath: 'path' });
      }
    };
  });
};

// Save directory handle to IndexedDB
export const saveDirectoryHandle = async (directoryHandle) => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIR_STORE], 'readwrite');
    const store = transaction.objectStore(DIR_STORE);

    await store.put({
      id: 'rootDirectory',
      handle: directoryHandle,
      name: directoryHandle.name,
      timestamp: Date.now()
    });

    console.log('Directory handle saved to IndexedDB');
  } catch (err) {
    console.error('Error saving directory handle:', err);
  }
};

// Load directory handle from IndexedDB
export const loadDirectoryHandle = async () => {
  try {
    const db = await initDB();
    const transaction = db.transaction([DIR_STORE], 'readonly');
    const store = transaction.objectStore(DIR_STORE);

    return new Promise((resolve, reject) => {
      const request = store.get('rootDirectory');
      request.onsuccess = () => resolve(request.result?.handle);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error('Error loading directory handle:', err);
    return null;
  }
};

// Save a file handle to IndexedDB
export const saveFileHandle = async (path, fileHandle) => {
  // Validate inputs
  if (!path || typeof path !== 'string') {
    console.error('Invalid path for saveFileHandle:', path);
    return;
  }

  if (!fileHandle) {
    console.error('Invalid fileHandle for saveFileHandle');
    return;
  }

  try {
    const db = await initDB();
    const transaction = db.transaction([FILE_STORE], 'readwrite');
    const store = transaction.objectStore(FILE_STORE);

    await store.put({
      path: path,
      handle: fileHandle,
      timestamp: Date.now()
    });

    console.log('✅ Saved file handle:', path);
  } catch (err) {
    console.error('Error saving file handle:', path, err);
  }
};

// Load a file handle from IndexedDB
export const loadFileHandle = async (path) => {
  try {
    const db = await initDB();
    const transaction = db.transaction([FILE_STORE], 'readonly');
    const store = transaction.objectStore(FILE_STORE);

    return new Promise((resolve, reject) => {
      const request = store.get(path);
      request.onsuccess = () => resolve(request.result?.handle);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error('Error loading file handle:', err);
    return null;
  }
};

// Load all file handles from IndexedDB
export const loadAllFileHandles = async () => {
  try {
    const db = await initDB();
    const transaction = db.transaction([FILE_STORE], 'readonly');
    const store = transaction.objectStore(FILE_STORE);

    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => {
        const handles = {};
        request.result.forEach(item => {
          handles[item.path] = item.handle;
        });
        resolve(handles);
      };
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    console.error('Error loading file handles:', err);
    return {};
  }
};

// Save open tabs to localStorage (without handles)
export const saveOpenTabs = (tabs, activeTab) => {
  // Strip handles before saving
  const tabsToSave = tabs.map(tab => ({
    name: tab.name,
    path: tab.path,
    type: tab.type
  }));

  localStorage.setItem('openTabs', JSON.stringify(tabsToSave));
  localStorage.setItem('activeTab', activeTab);
};

// Load open tabs from localStorage
export const loadOpenTabs = () => {
  const tabs = localStorage.getItem('openTabs');
  const activeTab = localStorage.getItem('activeTab');
  return {
    openTabs: tabs ? JSON.parse(tabs) : [],
    activeTab: activeTab || null
  };
};

// Clear all persisted data
export const clearPersistedData = async () => {
  localStorage.removeItem('openTabs');
  localStorage.removeItem('activeTab');

  const db = await initDB();
  const transaction = db.transaction([DIR_STORE, FILE_STORE], 'readwrite');

  transaction.objectStore(DIR_STORE).clear();
  transaction.objectStore(FILE_STORE).clear();

  console.log('All persisted data cleared');
};