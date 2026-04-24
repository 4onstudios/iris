import React, {
  createContext,
  useContext,
  useState,
  useMemo,
  useCallback,
} from "react";

type WorkspaceFile = {
  name?: string;
  path?: string;
  handle?: unknown;
  type?: string;
  size?: number;
  content?: string;
  isImage?: boolean;
  needsHandleRestore?: boolean;
  originalPath?: string;
  cursorInfo?: {
    line?: number;
    col?: number;
    startLine?: number;
    endLine?: number;
  };
  [key: string]: unknown;
};

type WorkspaceContextValue = {
  workspaceRoot: string | null;
  workspaceName: string | null;
  currentFile: WorkspaceFile | null;
  // eslint-disable-next-line no-unused-vars
  updateWorkspace: (path: string | null, name: string | null) => void;
  // eslint-disable-next-line no-unused-vars
  updateCurrentFile: (file: WorkspaceFile | null) => void;
  clearWorkspace: () => void;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

type WorkspaceProviderProps = {
  children: React.ReactNode;
};

export const useWorkspace = (): WorkspaceContextValue => {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error("useWorkspace must be used within WorkspaceProvider");
  }
  return context;
};

export const WorkspaceProvider = ({ children }: WorkspaceProviderProps) => {
  const [workspaceRoot, setWorkspaceRoot] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState<string | null>(null);
  const [currentFile, setCurrentFile] = useState<WorkspaceFile | null>(null);

  const updateWorkspace = useCallback((path: string | null, name: string | null) => {
    setWorkspaceRoot(path);
    setWorkspaceName(name);
    console.log("✅ Workspace updated:", path);
  }, []);

  const updateCurrentFile = useCallback((file: WorkspaceFile | null) => {
    console.log("📄 updateCurrentFile called with:", file?.path);

    // If file doesn't have a handle but we have a workspace structure,
    // try to restore the handle from the workspace
    if (
      file &&
      !file.handle &&
      typeof window !== "undefined" &&
      window.directoryHandle
    ) {
      console.log("🔄 Attempting to restore file handle for:", file.path);

      // Store file info for potential handle restoration (safe properties only)
      const fileWithRestoreInfo = {
        name: file.name,
        path: file.path,
        type: file.type,
        size: file.size,
        content: file.content,
        isImage: file.isImage,
        needsHandleRestore: true,
        originalPath: file.path,
      };

      setCurrentFile(fileWithRestoreInfo);
    } else {
      setCurrentFile(file);
    }
  }, []);

  const clearWorkspace = useCallback(() => {
    setWorkspaceRoot(null);
    setWorkspaceName(null);
    setCurrentFile(null);
  }, []);

  const value = useMemo(
    () => ({
      workspaceRoot,
      workspaceName,
      currentFile,
      updateWorkspace,
      updateCurrentFile,
      clearWorkspace,
    }),
    [
      workspaceRoot,
      workspaceName,
      currentFile,
      updateWorkspace,
      updateCurrentFile,
      clearWorkspace,
    ]
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
};
