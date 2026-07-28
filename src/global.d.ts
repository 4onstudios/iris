/* eslint-disable no-unused-vars */
declare module "*.css" {
  const value: string;
  export default value;
}

declare module "xterm/css/xterm.css" { }
declare module "../styles/Xterm.css" { }
declare module "diff";
declare module "*.mdx" {
  import React from "react";
  const MDXComponent: React.ComponentType<any>;
  export const meta: {
    title: string;
    description: string;
  };
  export default MDXComponent;
}

declare module "*.png" {
  const value: string;
  export default value;
}

declare module "*.jpg" {
  const value: string;
  export default value;
}

declare module "*.jpeg" {
  const value: string;
  export default value;
}

declare module "*.gif" {
  const value: string;
  export default value;
}

declare module "*.svg" {
  const value: string;
  export default value;
}

declare module "*.woff" {
  const value: string;
  export default value;
}

declare module "*.woff2" {
  const value: string;
  export default value;
}

declare module "*.ttf" {
  const value: string;
  export default value;
}

declare module "*.eot" {
  const value: string;
  export default value;
}

declare module "*.otf" {
  const value: string;
  export default value;
}

declare module "react" {
  interface InputHTMLAttributes<T> {
    webkitdirectory?: string;
    directory?: string;
  }
}

declare global {
  type FileSystemPermissionMode = "read" | "readwrite";
  type FileSystemPermissionState = "granted" | "denied" | "prompt";

  interface FileSystemHandlePermissionDescriptor {
    mode?: FileSystemPermissionMode;
  }

  interface FileSystemHandle {
    queryPermission(
      descriptor?: FileSystemHandlePermissionDescriptor
    ): Promise<FileSystemPermissionState>;
    requestPermission(
      descriptor?: FileSystemHandlePermissionDescriptor
    ): Promise<FileSystemPermissionState>;
  }

  interface Window {
    __TAURI__?: unknown;
    __TAURI_IPC__?: unknown;
    blobUrls?: Set<string>;
    directoryHandle?: any;
    eventBus?: {
      emit: (event: string, data?: any) => void;
    };
    __Events?: {
      OPEN_DIFF_TAB: string;
    };
    forceOpenDiffTab?: (payload?: {
      filePath?: string;
      originalContent?: string;
      modifiedContent?: string;
      diffContent?: string;
    }) => { filePath: string; diffKey: string };
    clearDiffTabDedup?: () => { cleared: true };
    lastEditorChange?: number;
    workspaceRoot?: string;
    showDirectoryPicker?: (
      options?: FileSystemHandlePermissionDescriptor
    ) => Promise<FileSystemDirectoryHandle>;
    showOpenFilePicker?: (options?: any) => Promise<any[]>;
    tauriWorkspaceStructure?: any;
    workspaceStructure?: any;
    _globalOpenedDiffs?: Set<string>;
  }
}

export { };