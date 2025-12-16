/**
 * Dynamic import helper for Tauri modules
 * Hides imports from webpack static analysis to prevent build errors in web mode
 */

export const tauriImport = (moduleName) => {
  // Check if we're in a Tauri environment first
  if (typeof window !== "undefined" && !window.__TAURI__) {
    // Not in Tauri, return a rejected promise
    return Promise.reject(
      new Error(`Module ${moduleName} not available in web mode`)
    );
  }

  // Use eval to completely hide from webpack
  // eslint-disable-next-line no-eval
  return eval('import("' + moduleName + '")');
};
