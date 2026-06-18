/**
 * Dynamic import helper for Tauri modules
 * In desktop mode: uses regular dynamic import to load native Tauri modules
 * In web mode: returns rejected promise since modules aren't available
 */

export const tauriImport = (moduleName: string): Promise<any> => {
  const CHUNK_RETRY_KEY = "iris:chunk-retry";

  const getGlobalTauriModule = (name: string): any | null => {
    if (typeof window === "undefined") {
      return null;
    }

    const tauriGlobal = (window as any).__TAURI__;
    if (!tauriGlobal || typeof tauriGlobal !== "object") {
      return null;
    }

    switch (name) {
      case "@tauri-apps/api/fs":
        return tauriGlobal.fs || null;
      case "@tauri-apps/api/dialog":
        return tauriGlobal.dialog || null;
      case "@tauri-apps/api/shell":
        return tauriGlobal.shell || null;
      case "@tauri-apps/api/clipboard":
        return tauriGlobal.clipboard || null;
      case "@tauri-apps/api/notification":
        return tauriGlobal.notification || null;
      case "@tauri-apps/api/path":
        return tauriGlobal.path || null;
      case "@tauri-apps/api/window":
        return tauriGlobal.window || null;
      case "@tauri-apps/api/app":
        return tauriGlobal.app || null;
      case "@tauri-apps/api/tauri": {
        const invoke = tauriGlobal.tauri?.invoke || tauriGlobal.invoke;
        return typeof invoke === "function" ? { invoke } : null;
      }
      default:
        return null;
    }
  };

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
    const globalModule = getGlobalTauriModule(moduleName);
    if (globalModule) {
      return Promise.resolve(globalModule);
    }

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
