/**
 * Dynamic import helper for Tauri modules
 * In desktop mode: uses regular dynamic import to load native Tauri modules
 * In web mode: returns rejected promise since modules aren't available
 */

export const tauriImport = (moduleName: string): Promise<any> => {
  // Check if we're in a Tauri environment
  if (typeof window !== "undefined" && window.__TAURI__) {
    // In Tauri desktop app - use direct dynamic import for native modules
    switch (moduleName) {
      case "@tauri-apps/api/fs":
        return import("@tauri-apps/api/fs");
      case "@tauri-apps/api/dialog":
        return import("@tauri-apps/api/dialog");
      case "@tauri-apps/api/shell":
        return import("@tauri-apps/api/shell");
      case "@tauri-apps/api/clipboard":
        return import("@tauri-apps/api/clipboard");
      case "@tauri-apps/api/notification":
        return import("@tauri-apps/api/notification");
      case "@tauri-apps/api/path":
        return import("@tauri-apps/api/path");
      case "@tauri-apps/api/window":
        return import("@tauri-apps/api/window");
      case "@tauri-apps/api/app":
        return import("@tauri-apps/api/app");
      case "@tauri-apps/api/tauri":
        return import("@tauri-apps/api/tauri");
      default:
        return Promise.reject(new Error(`Unknown Tauri module: ${moduleName}`));
    }
  }

  // Not in Tauri, return a rejected promise
  return Promise.reject(
    new Error(`Module ${moduleName} not available in web mode`)
  );
};
