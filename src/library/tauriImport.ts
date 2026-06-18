/**
 * Dynamic import helper for Tauri modules
 * In desktop mode: uses regular dynamic import to load native Tauri modules
 * In web mode: returns rejected promise since modules aren't available
 */

export const tauriImport = (moduleName: string): Promise<any> => {
  const CHUNK_RETRY_KEY = "iris:chunk-retry";

  const isChunkLoadError = (error: unknown): boolean => {
    const message =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : typeof error === "string"
          ? error
          : "";

    const lower = message.toLowerCase();

    return (
      lower.includes("loading chunk") ||
      lower.includes("chunkloaderror") ||
      lower.includes("failed to fetch dynamically imported module") ||
      lower.includes("importing a module script failed") ||
      lower.includes("load failed")
    );
  };

  const importWithChunkRetry = <T>(loader: () => Promise<T>): Promise<T> => {
    return loader()
      .then((mod) => {
        if (typeof window !== "undefined") {
          window.sessionStorage.removeItem(CHUNK_RETRY_KEY);
        }
        return mod;
      })
      .catch((error) => {
        if (
          typeof window !== "undefined" &&
          isChunkLoadError(error) &&
          !window.sessionStorage.getItem(CHUNK_RETRY_KEY)
        ) {
          window.sessionStorage.setItem(CHUNK_RETRY_KEY, "1");
          window.location.reload();
          // Do not keep the promise pending forever. If reload is blocked or
          // delayed, callers would remain stuck in loading states and the app
          // can appear dead. Trigger reload and fail fast so callers can recover.
          throw error;
        }

        if (typeof window !== "undefined") {
          window.sessionStorage.removeItem(CHUNK_RETRY_KEY);
        }
        throw error;
      });
  };

  // Check if we're in a Tauri environment
  if (typeof window !== "undefined" && window.__TAURI__) {
    // In Tauri desktop app - use direct dynamic import for native modules
    switch (moduleName) {
      case "@tauri-apps/api/fs":
        return importWithChunkRetry(() => import("@tauri-apps/api/fs"));
      case "@tauri-apps/api/dialog":
        return importWithChunkRetry(() => import("@tauri-apps/api/dialog"));
      case "@tauri-apps/api/shell":
        return importWithChunkRetry(() => import("@tauri-apps/api/shell"));
      case "@tauri-apps/api/clipboard":
        return importWithChunkRetry(() => import("@tauri-apps/api/clipboard"));
      case "@tauri-apps/api/notification":
        return importWithChunkRetry(() => import("@tauri-apps/api/notification"));
      case "@tauri-apps/api/path":
        return importWithChunkRetry(() => import("@tauri-apps/api/path"));
      case "@tauri-apps/api/window":
        return importWithChunkRetry(() => import("@tauri-apps/api/window"));
      case "@tauri-apps/api/app":
        return importWithChunkRetry(() => import("@tauri-apps/api/app"));
      case "@tauri-apps/api/tauri":
        return importWithChunkRetry(() => import("@tauri-apps/api/tauri"));
      default:
        return Promise.reject(new Error(`Unknown Tauri module: ${moduleName}`));
    }
  }

  // Not in Tauri, return a rejected promise
  return Promise.reject(
    new Error(`Module ${moduleName} not available in web mode`)
  );
};
