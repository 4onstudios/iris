import React, {
  createContext,
  useContext,
  useState,
  useMemo,
  useCallback,
} from "react";

const WorkspaceContext = createContext();

export const useWorkspace = () => {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error("useWorkspace must be used within WorkspaceProvider");
  }
  return context;
};

export const WorkspaceProvider = ({ children }) => {
  const [workspaceRoot, setWorkspaceRoot] = useState(null);
  const [workspaceName, setWorkspaceName] = useState(null);
  const [currentFile, setCurrentFile] = useState(null);

  const updateWorkspace = useCallback((path, name) => {
    setWorkspaceRoot(path);
    setWorkspaceName(name);
    console.log("✅ Workspace updated:", path);
  }, []);

  const updateCurrentFile = useCallback((file) => {
    console.log("📄 updateCurrentFile called with:", file?.path);

    // If file doesn't have a handle but we have a workspace structure,
    // try to restore the handle from the workspace
    if (file && !file.handle && typeof window !== "undefined" && window.directoryHandle) {
      console.log("🔄 Attempting to restore file handle for:", file.path);

      // Store file info for potential handle restoration (safe properties only)
      const fileWithRestoreInfo = {
        name: file.name,
        path: file.path,
        type: file.type,
        size: file.size,
        handle: file.handle,
        content: file.content,
        isImage: file.isImage,
        needsHandleRestore: true,
        originalPath: file.path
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
