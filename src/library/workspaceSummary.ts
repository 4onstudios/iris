export type WorkspaceNode = {
  type?: string;
  children?: WorkspaceNode[];
};

export type WorkspaceSummary = {
  hasRoot: boolean;
  fileCount: number;
};

export const countWorkspaceFiles = (node?: WorkspaceNode | null): number => {
  if (!node) return 0;
  if (node.type === "file") return 1;
  if (!Array.isArray(node.children) || node.children.length === 0) return 0;
  return node.children.reduce(
    (total, child) => total + countWorkspaceFiles(child),
    0,
  );
};

export const getWorkspaceSummaryFromRoot = (
  root?: WorkspaceNode | null,
): WorkspaceSummary => ({
  hasRoot: Boolean(root),
  fileCount: countWorkspaceFiles(root),
});

export const shouldShowEmptyWorkspaceState = ({
  summary,
  currentFile,
  activeTab,
}: {
  summary: WorkspaceSummary;
  currentFile?: unknown;
  activeTab?: string | null;
}): boolean =>
  summary.hasRoot && summary.fileCount === 0 && !currentFile && !activeTab;
