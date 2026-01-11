import { isTauri } from './tauri';
import { tauriImport } from './tauriImport';

let diffsCache = {};
let dbPath = null;

// Set project path - MUST be called when opening a folder
export const setProjectPath = (projectPath) => {
  if (!projectPath) return;
  dbPath = `${projectPath}/.iris-diffs.json`;
  console.log('[DIFF-STORAGE] Database path set:', dbPath);
};

// Initialize diff storage
export const initDiffStorage = async () => {
  if (!isTauri() || !dbPath) return null;

  try {
    const { readTextFile } = await tauriImport('@tauri-apps/api/fs');

    try {
      const data = await readTextFile(dbPath);
      diffsCache = JSON.parse(data);
      console.log('✅ Diff storage initialized - loaded', Object.keys(diffsCache).length, 'diffs');
    } catch (err) {
      diffsCache = {};
      console.log('✅ Diff storage initialized (new)');
    }

    return true;
  } catch (err) {
    console.error('Failed to init diff storage:', err);
    return null;
  }
};

// Saving to disk
const saveToDisk = async () => {
  if (!isTauri() || !dbPath) return;

  try {
    const { writeTextFile } = await tauriImport('@tauri-apps/api/fs');
    await writeTextFile(dbPath, JSON.stringify(diffsCache, null, 2));
  } catch (err) {
    console.error('[DIFF-STORAGE] Save failed:', err);
  }
};

// Save diff (in-memory only - no persistence)
export const saveDiffToDB = async (diffData) => {
  if (!isTauri()) return;

  diffsCache[diffData.filePath] = {
    file_path: diffData.filePath,
    original_content: diffData.originalContent,
    modified_content: diffData.modifiedContent,
    diff_content: diffData.diffContent,
    lines_added: diffData.linesAdded,
    lines_removed: diffData.linesRemoved,
    timestamp: Date.now()
  };

  // await saveToDisk();
  console.log('[DIFF-STORAGE] ✅ Saved to memory:', diffData.filePath);
};

// Get diff for a file
export const getDiffFromDB = async (filePath) => {
  return diffsCache[filePath] || null;
};

// Get all diffs
export const getAllDiffsFromDB = async () => {
  return Object.values(diffsCache);
};

// Delete diff
export const deleteDiffFromDB = async (filePath) => {
  delete diffsCache[filePath];
  await saveToDisk();
};

// Close database
export const closeDiffStorage = async () => {
  await saveToDisk();
};

// Get database path
export const getDiffStoragePath = async () => {
  return dbPath;
};
