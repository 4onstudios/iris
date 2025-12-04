import React, { createContext, useContext, useState } from "react";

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

  const updateWorkspace = (path, name) => {
    setWorkspaceRoot(path);
    setWorkspaceName(name);
    console.log("✅ Workspace updated:", path);
  };

  const updateCurrentFile = (file) => {
    setCurrentFile(file);
    console.log("📄 Current file updated:", file?.path || file?.name);
  };

  const clearWorkspace = () => {
    setWorkspaceRoot(null);
    setWorkspaceName(null);
    setCurrentFile(null);
  };

  return (
    <WorkspaceContext.Provider
      value={{
        workspaceRoot,
        workspaceName,
        currentFile,
        updateWorkspace,
        updateCurrentFile,
        clearWorkspace,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};
