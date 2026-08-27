import React, { useEffect, useMemo, useRef } from "react";
import { ControlledTreeEnvironment, Tree } from "react-complex-tree";
import { Folder, FolderOpen } from "../icons";
import { ICON_SIZE } from "../../library/iconSizes";
import { getFileConfig, getFolderConfig } from "../../library/fileTypes";
import {
  type ExplorerNode,
  type ExplorerNodeType,
  type FileExplorerTreeProps,
} from "./index";
import "react-complex-tree/lib/style-modern.css";

type RctItem = {
  index: string;
  isFolder?: boolean;
  children?: string[];
  canMove?: boolean;
  canRename?: boolean;
  data: {
    name: string;
    path: string;
    nodeType: ExplorerNodeType;
  };
};

const TREE_ID = "iris-explorer-tree";

type NodeStatus = {
  isDirty: boolean;
  isNew: boolean;
  isModified: boolean;
};

const ExplorerTree = ({
  rootNode,
  selectedFile,
  expandedFolders,
  dirtyByPath,
  gitStatusByPath,
  renamingPath,
  renameValue,
  onRenameValueChange,
  onConfirmRename,
  onCancelRename,
  newFileParentPath,
  newFileName,
  onNewFileNameChange,
  onConfirmNewFile,
  onCancelNewFile,
  newFolderParentPath,
  newFolderName,
  onNewFolderNameChange,
  onConfirmNewFolder,
  onCancelNewFolder,
  onMoveItem,
  onSelectPath,
  onExternalFileDragStart,
  onToggleFolder,
  onOpenFile,
  onContextMenu,
}: FileExplorerTreeProps) => {
  const itemRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const items = useMemo(() => {
    const map: Record<string, RctItem> = {};

    const walk = (node: ExplorerNode) => {
      const childIds = Array.isArray(node.children)
        ? node.children.map((child) => child.path)
        : [];

      map[node.path] = {
        index: node.path,
        isFolder: node.type === "folder",
        children: childIds,
        canMove: false,
        canRename: false,
        data: {
          name: node.name,
          path: node.path,
          nodeType: node.type,
        },
      };

      if (Array.isArray(node.children)) {
        node.children.forEach((child) => {
          walk(child);
        });
      }
    };

    walk(rootNode);
    return map;
  }, [rootNode]);

  const viewState = useMemo(() => {
    const expanded = Array.from(expandedFolders).filter((path) => Boolean(items[path]?.isFolder));

    return {
      [TREE_ID]: {
        expandedItems: expanded,
        selectedItems: selectedFile ? [selectedFile] : [],
        focusedItem: selectedFile || undefined,
      },
    };
  }, [expandedFolders, items, selectedFile]);

  const statusByPath = useMemo(() => {
    const memo: Record<string, NodeStatus> = {};

    const normalizeFolderPath = (path: string): string =>
      path.replace(/\\/g, "/").replace(/\/+$/, "");

    const folderPathSet = new Set<string>();
    for (const [path, item] of Object.entries(items)) {
      if (item.isFolder) {
        folderPathSet.add(normalizeFolderPath(path));
      }
    }

    const knownStatusByFolderPath: Record<string, {
      isDirty: boolean;
      isNew: boolean;
      isModified: boolean;
    }> = {};

    const getKnownFolderStatus = (normalizedFolderPath: string): NodeStatus => {
      const existing = knownStatusByFolderPath[normalizedFolderPath];
      if (existing) {
        return existing;
      }

      const created = { isDirty: false, isNew: false, isModified: false };
      knownStatusByFolderPath[normalizedFolderPath] = created;
      return created;
    };

    const markAncestorFolders = (
      filePath: string,
      apply: (status: NodeStatus) => void,
    ) => {
      let current = normalizeFolderPath(filePath);

      while (true) {
        const idx = current.lastIndexOf("/");
        if (idx <= 0) {
          break;
        }

        current = current.slice(0, idx);
        if (!folderPathSet.has(current)) {
          continue;
        }

        apply(getKnownFolderStatus(current));
      }
    };

    for (const [filePath, isDirty] of Object.entries(dirtyByPath)) {
      if (!isDirty) {
        continue;
      }

      markAncestorFolders(filePath, (status) => {
        status.isDirty = true;
      });
    }

    for (const [filePath, status] of Object.entries(gitStatusByPath)) {
      const hasNew = Boolean(status?.isNew);
      const hasModified = Boolean(status?.isModified) || hasNew;

      if (!hasNew && !hasModified) {
        continue;
      }

      markAncestorFolders(filePath, (folderStatus) => {
        folderStatus.isNew = folderStatus.isNew || hasNew;
        folderStatus.isModified = folderStatus.isModified || hasModified;
      });
    }

    const computeStatus = (path: string): NodeStatus => {
      if (memo[path]) {
        return memo[path];
      }

      const item = items[path];
      if (!item) {
        const empty = { isDirty: false, isNew: false, isModified: false };
        memo[path] = empty;
        return empty;
      }

      if (!item.isFolder) {
        const isDirty = Boolean(dirtyByPath[path]);
        const gitStatus = gitStatusByPath[path];
        const isNew = Boolean(gitStatus?.isNew);
        const isModified = Boolean(gitStatus?.isModified) || isNew;
        const leaf = { isDirty, isNew, isModified };
        memo[path] = leaf;
        return leaf;
      }

      let hasDirtyFromLoaded = false;
      let hasNewFromLoaded = false;
      let hasModifiedFromLoaded = false;

      for (const childPath of item.children || []) {
        const childStatus: NodeStatus = computeStatus(childPath);
        hasDirtyFromLoaded = hasDirtyFromLoaded || childStatus.isDirty;
        hasNewFromLoaded = hasNewFromLoaded || childStatus.isNew;
        hasModifiedFromLoaded = hasModifiedFromLoaded || childStatus.isModified;

        if (hasDirtyFromLoaded && hasNewFromLoaded && hasModifiedFromLoaded) {
          break;
        }
      }

      const knownFolderStatus = knownStatusByFolderPath[normalizeFolderPath(path)] || {
        isDirty: false,
        isNew: false,
        isModified: false,
      };

      const folder = {
        isDirty: hasDirtyFromLoaded || knownFolderStatus.isDirty,
        isNew: hasNewFromLoaded || knownFolderStatus.isNew,
        isModified:
          hasModifiedFromLoaded ||
          knownFolderStatus.isModified ||
          hasNewFromLoaded ||
          knownFolderStatus.isNew,
      };
      memo[path] = folder;
      return folder;
    };

    Object.keys(items).forEach((path) => {
      computeStatus(path);
    });

    return memo;
  }, [dirtyByPath, gitStatusByPath, items]);

  useEffect(() => {
    if (!selectedFile) {
      return;
    }

    const selectedRow = itemRowRefs.current[selectedFile];
    if (!selectedRow) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      selectedRow.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [expandedFolders, selectedFile]);

  const getParentFolderPath = (path: string): string | null => {
    const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
    const idx = normalized.lastIndexOf("/");
    if (idx <= 0) {
      return null;
    }
    return normalized.slice(0, idx);
  };

  return (
    <div className="file-explorer-rct">
      <ControlledTreeEnvironment
        items={items as any}
        getItemTitle={(item: any) => item.data?.name || ""}
        viewState={viewState as any}
        canDragAndDrop
        canDropOnFolder
        canDropOnNonFolder={false}
        canReorderItems={false}
        onSelectItems={(selectedItemIds: Array<string | number>) => {
          const primary = Array.isArray(selectedItemIds) ? selectedItemIds[0] : undefined;
          if (typeof primary === "string" && primary.length > 0) {
            onSelectPath(primary);
            return;
          }
          if (typeof primary === "number") {
            onSelectPath(String(primary));
          }
        }}
        onFocusItem={(item: any) => {
          const path = typeof item?.data?.path === "string" ? item.data.path : undefined;
          if (typeof path === "string" && path.length > 0) {
            onSelectPath(path);
          }
        }}
        canDrag={(draggedItems: any[]) => {
          return draggedItems.every((dragged) => {
            const index = typeof dragged?.index === "string" ? dragged.index : "";
            return Boolean(index) && index !== rootNode.path;
          });
        }}
        onDrop={async (draggedItems: any[], target: any) => {
          const targetType = typeof target?.targetType === "string" ? target.targetType : "";
          let destinationFolderPath: string | null = null;

          if (targetType === "item") {
            const targetItemPath = typeof target?.targetItem === "string" ? target.targetItem : "";
            const targetItem = targetItemPath ? items[targetItemPath] : undefined;

            if (targetItem?.isFolder) {
              destinationFolderPath = targetItemPath;
            } else if (targetItemPath) {
              destinationFolderPath = getParentFolderPath(targetItemPath);
            }
          } else if (targetType === "between-items") {
            destinationFolderPath =
              typeof target?.parentItem === "string" ? target.parentItem : null;
          } else if (targetType === "root") {
            destinationFolderPath = rootNode.path;
          }

          if (!destinationFolderPath) {
            return;
          }

          for (const draggedItem of draggedItems) {
            const sourcePath =
              typeof draggedItem?.index === "string"
                ? draggedItem.index
                : typeof draggedItem?.data?.path === "string"
                  ? draggedItem.data.path
                  : "";

            if (!sourcePath || sourcePath === destinationFolderPath) {
              continue;
            }

            await onMoveItem(sourcePath, destinationFolderPath);
          }
        }}
        onExpandItem={(item: any) => {
          const path = item?.data?.path;
          if (typeof path === "string") {
            onToggleFolder(path);
          }
        }}
        onCollapseItem={(item: any) => {
          const path = item?.data?.path;
          if (typeof path === "string") {
            onToggleFolder(path);
          }
        }}
        onPrimaryAction={(item: any) => {
          const path = item?.data?.path;
          const name = item?.data?.name;
          const nodeType = item?.data?.nodeType as ExplorerNodeType | undefined;

          if (typeof path !== "string" || typeof name !== "string") {
            return;
          }

          if (nodeType === "folder") {
            onToggleFolder(path);
            return;
          }

          onOpenFile({
            name,
            path,
            type: "file",
          });
        }}
        renderItem={({ item, title, arrow, children, context, depth }: any) => {
          const nodeType = item?.data?.nodeType as ExplorerNodeType | undefined;
          const itemPath = item?.data?.path as string | undefined;
          const itemName = item?.data?.name as string | undefined;
          const isFolder = nodeType === "folder";
          const isExpanded = Boolean(context?.isExpanded);
          const isRenaming = Boolean(itemPath && renamingPath === itemPath);
          const fileConfig = getFileConfig(itemName);
          const folderConfig = isFolder ? getFolderConfig(itemName, isExpanded) : undefined;
          const FileIcon = fileConfig.icon;
          const FolderIcon = isExpanded ? FolderOpen : Folder;
          const status = itemPath
            ? statusByPath[itemPath] || { isDirty: false, isNew: false, isModified: false }
            : { isDirty: false, isNew: false, isModified: false };
          const isDraggingOver = Boolean(context?.isDraggingOver);
          const isDraggingOverParent = Boolean(context?.isDraggingOverParent);
          const isFocused = Boolean(context?.isFocused);
          const isSelected = Boolean(context?.isSelected) || selectedFile === itemPath;
          const interactiveProps = (context?.interactiveElementProps || {}) as {
            onClick?: (event: React.MouseEvent) => void;
          };

          return (
            <li
              {...context.itemContainerWithChildrenProps}
              className={`rct-item-node ${isDraggingOver ? "drag-over" : ""} ${isDraggingOverParent ? "drag-over-parent" : ""}`.trim()}
            >
              <div
                {...context.itemContainerWithoutChildrenProps}
                {...interactiveProps}
                ref={(element) => {
                  if (!itemPath) {
                    return;
                  }

                  if (element) {
                    itemRowRefs.current[itemPath] = element;
                    return;
                  }

                  delete itemRowRefs.current[itemPath];
                }}
                className={`rct-item-row ${isSelected ? "selected" : ""} ${isDraggingOver ? "drag-over" : ""} ${isDraggingOverParent ? "drag-over-parent" : ""} ${isFocused ? "focused" : ""}`.trim()}
                style={{
                  paddingLeft: `${(typeof depth === "number" ? depth : 0) * 12 + 8}px`,
                }}
                draggable={isFolder ? undefined : "true"}
                onDragStart={(e) => {
                  if (isFolder || !itemPath || !itemName) {
                    return;
                  }

                  if (typeof onExternalFileDragStart !== "function") {
                    return;
                  }

                  onExternalFileDragStart(e, {
                    name: itemName,
                    path: itemPath,
                    type: "file",
                  });
                }}
                onClick={(e) => {
                  interactiveProps.onClick?.(e);

                  if (!itemPath || !itemName || isRenaming) {
                    return;
                  }

                  onSelectPath(itemPath);

                  if (isFolder) {
                    onToggleFolder(itemPath);
                    return;
                  }

                  onOpenFile({
                    name: itemName,
                    path: itemPath,
                    type: "file",
                  });
                }}
                onContextMenu={(e) => {
                  if (itemPath && itemName) {
                    onContextMenu(e, itemPath, itemName, nodeType === "folder");
                  }
                }}
              >
                <span className="rct-arrow-slot">{arrow}</span>
                {isFolder ? (
                  <span className="folder-icon" style={{ color: folderConfig?.color }}>
                    {folderConfig.iconSource ? (
                      <img className="folder-icon-image" src={folderConfig.iconSource} alt="" />
                    ) : (
                      <FolderIcon width={ICON_SIZE.control} height={ICON_SIZE.control} color={folderConfig.color} />
                    )}
                  </span>
                ) : (
                  <span className="file-icon" style={{ color: fileConfig.color }}>
                    {fileConfig.iconSource ? (
                      <img src={fileConfig.iconSource} alt="" />
                    ) : (
                      <FileIcon width={ICON_SIZE.compact} height={ICON_SIZE.compact} color={fileConfig.color} />
                    )}
                  </span>
                )}
                {isRenaming ? (
                  <input
                    value={renameValue}
                    onChange={(e) => onRenameValueChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        onConfirmRename();
                      }
                      if (e.key === "Escape") {
                        onCancelRename();
                      }
                    }}
                    onBlur={() => {
                      onCancelRename();
                    }}
                    className="inline-input"
                    autoFocus
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <span className="rct-item-label">{title}</span>
                )}
                {status.isDirty ? (
                  <span className="file-status-badge dirty" title="Unsaved changes">●</span>
                ) : status.isNew ? (
                  <span className="file-status-badge new" title="New file">U</span>
                ) : status.isModified ? (
                  <span className="file-status-badge modified" title="Modified">M</span>
                ) : null}
              </div>

              {isFolder && isExpanded && itemPath === newFileParentPath ? (
                <div className="rct-inline-input-row">
                  <input
                    value={newFileName}
                    onChange={(e) => onNewFileNameChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        onConfirmNewFile();
                      }
                      if (e.key === "Escape") {
                        onCancelNewFile();
                      }
                    }}
                    onBlur={() => {
                      onCancelNewFile();
                    }}
                    placeholder="filename.ts"
                    className="inline-input"
                    autoFocus
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
              ) : null}

              {isFolder && isExpanded && itemPath === newFolderParentPath ? (
                <div className="rct-inline-input-row">
                  <input
                    value={newFolderName}
                    onChange={(e) => onNewFolderNameChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        onConfirmNewFolder();
                      }
                      if (e.key === "Escape") {
                        onCancelNewFolder();
                      }
                    }}
                    onBlur={() => {
                      onCancelNewFolder();
                    }}
                    placeholder="folder-name"
                    className="inline-input"
                    autoFocus
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
              ) : null}

              {children}
            </li>
          );
        }}
      >
        <Tree treeId={TREE_ID} rootItem={rootNode.path} treeLabel="Explorer" />
      </ControlledTreeEnvironment>
    </div>
  );
};

export default ExplorerTree;
