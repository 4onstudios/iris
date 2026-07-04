export type ExplorerNodeType = "file" | "folder";

export type ExplorerNode = {
  name: string;
  path: string;
  type: ExplorerNodeType;
  children?: ExplorerNode[];
  _needsLoad?: boolean;
  _handle?: FileSystemDirectoryHandle;
};

export type ExplorerFileNode = ExplorerNode & { type: "file" };

export type ContextMenuState = {
  x: number;
  y: number;
  path: string;
  name: string;
  isFolder: boolean;
};

export type OpenFileOptions = {
  openInPreviewTab?: boolean;
  openInNewTab?: boolean;
  allowOutsideWorkspace?: boolean;
};

export type CachedHandle = File | FileSystemDirectoryHandle | FileSystemFileHandle;

export type GitStatusByPath = Record<string, { isNew: boolean; isModified: boolean }>;

export type FileExplorerTreeProps = {
  rootNode: ExplorerNode;
  selectedFile: string | null;
  expandedFolders: Set<string>;
  dirtyByPath: Record<string, boolean>;
  gitStatusByPath: GitStatusByPath;
  renamingPath: string | null;
  renameValue: string;
  onRenameValueChange: (value: string) => void;
  onConfirmRename: () => void;
  onCancelRename: () => void;
  newFileParentPath: string | null;
  newFileName: string;
  onNewFileNameChange: (value: string) => void;
  onConfirmNewFile: () => void;
  onCancelNewFile: () => void;
  newFolderParentPath: string | null;
  newFolderName: string;
  onNewFolderNameChange: (value: string) => void;
  onConfirmNewFolder: () => void;
  onCancelNewFolder: () => void;
  onMoveItem: (sourcePath: string, destinationFolderPath: string) => Promise<void> | void;
  onSelectPath: (path: string) => void;
  onExternalFileDragStart?: (e: React.DragEvent<HTMLDivElement>, file: ExplorerFileNode) => void;
  onToggleFolder: (path: string) => void;
  onOpenFile: (node: ExplorerNode) => void;
  onContextMenu: (
    e: React.MouseEvent,
    path: string,
    name: string,
    isFolder: boolean,
  ) => void;
};
