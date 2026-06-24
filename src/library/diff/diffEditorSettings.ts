export const DIFF_COLLAPSE_UNCHANGED_REGIONS_STORAGE_KEY = "settings.diffCollapseUnchangedRegions";
export const DIFF_SHOW_MOVED_BLOCKS_STORAGE_KEY = "settings.diffShowMovedBlocks";

const readBooleanSetting = (key: string, defaultValue: boolean): boolean => {
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) return defaultValue;
    return JSON.parse(stored) === true;
  } catch {
    return defaultValue;
  }
};

export const getStoredDiffCollapseUnchangedRegions = (defaultValue = false): boolean =>
  readBooleanSetting(DIFF_COLLAPSE_UNCHANGED_REGIONS_STORAGE_KEY, defaultValue);

export const getStoredDiffShowMovedBlocks = (defaultValue = false): boolean =>
  readBooleanSetting(DIFF_SHOW_MOVED_BLOCKS_STORAGE_KEY, defaultValue);

export const persistDiffShowMovedBlocks = (value: boolean): void => {
  try {
    localStorage.setItem(DIFF_SHOW_MOVED_BLOCKS_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Best effort persistence.
  }
};
