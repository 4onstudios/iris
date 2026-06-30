import type { Dispatch, SetStateAction } from "react";

export type ZoomControls = {
  zoomIn: () => void;
  zoomOut: () => void;
  resetTransform: () => void;
};

export type AppKeydownHandlerOptions = {
  isSettingsOpen: boolean;
  isSplitView: boolean;
  getActiveImageControls: () => ZoomControls | null;
  toggleTerminal: () => void;
  toggleSidebar: () => void;
  toggleChatBot: () => void;
  focusQuickOpen: () => void;
  toggleSettings: () => void;
  closeSettings: () => void;
  saveCurrentFile: () => void;
  viewCurrentDiff: () => void;
  openSplitView: () => void;
  closeSplitView: () => void;
  setUiZoom: Dispatch<SetStateAction<number>>;
  setEditorZoom: Dispatch<SetStateAction<number>>;
};

export type NavShortcutHandlerOptions = {
  navigateBack: () => void;
  navigateForward: () => void;
};
