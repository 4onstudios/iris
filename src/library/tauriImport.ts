/**
 * Dynamic import helper for Tauri modules
 * In desktop mode: uses regular dynamic import to load native Tauri modules
 * In web mode: returns rejected promise since modules aren't available
 */

export const tauriImport = (moduleName: string): Promise<any> => {
  const CHUNK_RETRY_KEY = "iris:chunk-retry";
  const importCache = ((tauriImport as any).__cache ||= new Map<string, Promise<any>>()) as Map<string, Promise<any>>;

  const isDesktopRuntime = (): boolean => {
    if (typeof window === "undefined") {
      return false;
    }

    const hostname = window.location?.hostname || "";
    const protocol = window.location?.protocol || "";
    const userAgent = window.navigator?.userAgent || "";

    return (
      (window as any).__TAURI__ !== undefined ||
      (window as any).__TAURI_IPC__ !== undefined ||
      hostname === "tauri.localhost" ||
      hostname.endsWith(".tauri.localhost") ||
      protocol === "tauri:" ||
      /\bTauri\b/i.test(userAgent)
    );
  };

  const createClipboardFallbackModule = () => ({
    writeText: async (value: string) => {
      const text = typeof value === "string" ? value : String(value ?? "");
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
      throw new Error("Clipboard write unavailable");
    },
    readText: async () => {
      if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
        return navigator.clipboard.readText();
      }
      return "";
    },
  });

  const createNotificationFallbackModule = () => ({
    sendNotification: async ({ title, body }: { title: string; body?: string }) => {
      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        new Notification(title, { body });
      }
    },
    isPermissionGranted: async () => {
      if (typeof window === "undefined" || !("Notification" in window)) {
        return false;
      }
      return Notification.permission === "granted";
    },
    requestPermission: async () => {
      if (typeof window === "undefined" || !("Notification" in window)) {
        return false;
      }
      const permission = await Notification.requestPermission();
      return permission === "granted";
    },
  });

  const createFsCompatModule = (fs: any) => ({
    ...fs,
    createDir: fs.createDir || fs.mkdir,
    removeFile: fs.removeFile || ((path: string | URL) => fs.remove(path)),
    removeDir: fs.removeDir || ((path: string | URL, options?: Record<string, unknown>) => fs.remove(path, options)),
    renameFile: fs.renameFile || fs.rename,
    readBinaryFile: fs.readBinaryFile || fs.readFile,
    writeBinaryFile: fs.writeBinaryFile || fs.writeFile,
    metadata: fs.metadata || fs.stat,
  });

  const getGlobalTauriModule = (name: string): any | null => {
    if (typeof window === "undefined") {
      return null;
    }

    const tauriGlobal = (window as any).__TAURI__;
    if (!tauriGlobal || typeof tauriGlobal !== "object") {
      return null;
    }

    switch (name) {
      case "@tauri-apps/api": {
        const invoke = tauriGlobal.core?.invoke || tauriGlobal.tauri?.invoke || tauriGlobal.invoke;
        return typeof invoke === "function" ? { invoke } : null;
      }
      case "@tauri-apps/api/core": {
        const invoke = tauriGlobal.core?.invoke || tauriGlobal.tauri?.invoke || tauriGlobal.invoke;
        return typeof invoke === "function" ? { invoke } : null;
      }
      case "@tauri-apps/api/fs":
        return tauriGlobal.fs ? createFsCompatModule(tauriGlobal.fs) : null;
      case "@tauri-apps/plugin-fs":
        return tauriGlobal.fs || null;
      case "@tauri-apps/api/dialog":
        return tauriGlobal.dialog || null;
      case "@tauri-apps/api/shell":
        return tauriGlobal.shell || null;
      case "@tauri-apps/api/clipboard":
        return tauriGlobal.clipboard || createClipboardFallbackModule();
      case "@tauri-apps/api/notification":
        return tauriGlobal.notification || createNotificationFallbackModule();
      case "@tauri-apps/api/path":
        return tauriGlobal.path || null;
      case "@tauri-apps/api/window":
        return tauriGlobal.window || null;
      case "@tauri-apps/api/app":
        return tauriGlobal.app || null;
      case "@tauri-apps/api/tauri": {
        const invoke = tauriGlobal.core?.invoke || tauriGlobal.tauri?.invoke || tauriGlobal.invoke;
        return typeof invoke === "function" ? { invoke } : null;
      }
      default:
        return null;
    }
  };

  const loadInvokeModule = async (): Promise<{ invoke: (...args: any[]) => Promise<any> }> => {
    try {
      const coreMod = await import("@tauri-apps/api/core");
      if (typeof coreMod.invoke === "function") {
        return { invoke: coreMod.invoke };
      }
    } catch {
      // Fall through to legacy top-level api import for mixed dependency trees.
    }

    const apiMod = await import("@tauri-apps/api");
    const invoke = (apiMod as { invoke?: (...args: any[]) => Promise<any> }).invoke;
    if (typeof invoke === "function") {
      return { invoke };
    }

    throw new Error("Tauri invoke API not available");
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
      (lower.includes("load failed") &&
        (lower.includes("module") ||
          lower.includes("script") ||
          lower.includes("chunk")))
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
          const fallback = getGlobalTauriModule(moduleName);
          if (fallback) {
            window.sessionStorage.removeItem(CHUNK_RETRY_KEY);
            return fallback as T;
          }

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
  if (isDesktopRuntime()) {
    const globalModule = getGlobalTauriModule(moduleName);
    if (globalModule) {
      return Promise.resolve(globalModule);
    }

    const cached = importCache.get(moduleName);
    if (cached) {
      return cached;
    }

    // In Tauri desktop app - use direct dynamic import for native modules
    const cache = <T>(promise: Promise<T>): Promise<T> => {
      importCache.set(moduleName, promise as Promise<any>);
      return promise.catch((error) => {
        importCache.delete(moduleName);
        throw error;
      });
    };

    switch (moduleName) {
      case "@tauri-apps/api":
        return cache(importWithChunkRetry(() => loadInvokeModule()));
      case "@tauri-apps/api/core":
        return cache(importWithChunkRetry(() => loadInvokeModule()));
      case "@tauri-apps/api/fs":
        return cache(
          importWithChunkRetry(() =>
            import("@tauri-apps/plugin-fs").then(createFsCompatModule),
          ),
        );
      case "@tauri-apps/plugin-fs":
        return cache(importWithChunkRetry(() => import("@tauri-apps/plugin-fs")));
      case "@tauri-apps/api/dialog":
        return cache(
          importWithChunkRetry(() => import("@tauri-apps/plugin-dialog")),
        );
      case "@tauri-apps/api/shell":
        return cache(importWithChunkRetry(() => import("@tauri-apps/plugin-shell")));
      case "@tauri-apps/api/clipboard":
        return cache(Promise.resolve(createClipboardFallbackModule()));
      case "@tauri-apps/plugin-cli":
        return cache(importWithChunkRetry(() => import("@tauri-apps/plugin-cli")));
      case "@tauri-apps/api/notification":
        return cache(Promise.resolve(createNotificationFallbackModule()));
      case "@tauri-apps/api/path":
        return cache(importWithChunkRetry(() => import("@tauri-apps/api/path")));
      case "@tauri-apps/api/window":
        return cache(importWithChunkRetry(() => import("@tauri-apps/api/window")));
      case "@tauri-apps/api/webviewWindow":
        return cache(importWithChunkRetry(() => import("@tauri-apps/api/webviewWindow")));
      case "@tauri-apps/api/app":
        return cache(importWithChunkRetry(() => import("@tauri-apps/api/app")));
      case "@tauri-apps/api/tauri":
        return cache(importWithChunkRetry(() => loadInvokeModule()));
      default:
        return Promise.reject(new Error(`Unknown Tauri module: ${moduleName}`));
    }
  }

  // Not in Tauri, return a rejected promise
  return Promise.reject(
    new Error(`Module ${moduleName} not available in web mode`)
  );
};

export const preloadTauriImports = async (): Promise<void> => {
  if (typeof window === "undefined") {
    return;
  }

  const hostname = window.location?.hostname || "";
  const protocol = window.location?.protocol || "";
  const userAgent = window.navigator?.userAgent || "";

  if (
    (window as any).__TAURI__ === undefined &&
    (window as any).__TAURI_IPC__ === undefined &&
    hostname !== "tauri.localhost" &&
    !hostname.endsWith(".tauri.localhost") &&
    protocol !== "tauri:" &&
    !/\bTauri\b/i.test(userAgent)
  ) {
    return;
  }

  await Promise.allSettled([
    tauriImport("@tauri-apps/api"),
    tauriImport("@tauri-apps/api/fs"),
    tauriImport("@tauri-apps/api/dialog"),
    tauriImport("@tauri-apps/api/shell"),
    tauriImport("@tauri-apps/api/clipboard"),
    tauriImport("@tauri-apps/plugin-cli"),
    tauriImport("@tauri-apps/api/notification"),
    tauriImport("@tauri-apps/api/path"),
    tauriImport("@tauri-apps/api/window"),
    tauriImport("@tauri-apps/api/webviewWindow"),
    tauriImport("@tauri-apps/api/app"),
    tauriImport("@tauri-apps/api/tauri"),
  ]);
};
