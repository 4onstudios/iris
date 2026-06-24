type DiffEditorOptionsOverrides = Record<string, unknown>;

/**
 * Shared Monaco DiffEditor options for Iris surfaces.
 * Keep this in one place so DiffEditor and GitDiffEditor stay consistent.
 */
export const getSharedMonacoDiffEditorOptions = (
  sharedEditorOptions: Record<string, unknown>,
  overrides: DiffEditorOptionsOverrides = {},
): Record<string, unknown> => ({
  ...sharedEditorOptions,
  renderSideBySide: true,
  renderIndicators: true,
  renderMarginRevertIcon: true,
  enableSplitViewResizing: true,
  useInlineViewWhenSpaceIsLimited: false,
  renderSideBySideInlineBreakpoint: Number.MAX_SAFE_INTEGER,
  hideUnchangedRegions: {
    enabled: false,
    contextLineCount: 3,
    minimumLineCount: 3,
    revealLineCount: 12,
  },
  ignoreTrimWhitespace: true,
  diffWordWrap: "on",
  diffAlgorithm: "advanced",
  renderOverviewRuler: true,
  readOnly: true,
  originalEditable: false,
  wordWrap: "on",
  lineNumbers: "on",
  automaticLayout: true,
  scrollBeyondLastLine: true,
  minimap: {
    enabled: true,
    renderCharacters: false,
    showSlider: "mouseover",
    size: "proportional",
  },
  ...overrides,
});
