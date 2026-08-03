import {
  APP_EDITOR_ZOOM_CONFIG,
  APP_UI_ZOOM_CONFIG,
  isZoomInShortcut,
  isZoomOutShortcut,
  isZoomResetShortcut,
  stepEditorZoomLevel,
  stepUiZoomLevel,
} from "../appZoom";
import { isEditableTarget } from "./editableTarget";
import type { AppKeydownHandlerOptions } from "./types";

const isTerminalToggleShortcut = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) &&
  (event.key === "`" || event.code === "Backquote");

const isQuickOpenShortcut = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) && !event.altKey && event.code === "KeyP";

export const createAppKeydownHandler = ({
  isSettingsOpen,
  isSplitView,
  getActiveImageControls,
  toggleTerminal,
  toggleSidebar,
  toggleChatBot,
  focusQuickOpen,
  toggleSettings,
  closeSettings,
  saveCurrentFile,
  viewCurrentDiff,
  openSplitView,
  closeSplitView,
  setUiZoom,
  setEditorZoom,
}: AppKeydownHandlerOptions) => {
  return (event: KeyboardEvent) => {
    const isModifierPressed = event.metaKey || event.ctrlKey;

    if (isModifierPressed) {
      const isEditorOnlyZoom = event.altKey;
      const editorCommandStep = APP_EDITOR_ZOOM_CONFIG.commandStep ?? 1;

      if (isZoomInShortcut(event)) {
        event.preventDefault();
        if (isEditorOnlyZoom) {
          setEditorZoom((prev) =>
            stepEditorZoomLevel(prev, editorCommandStep),
          );
        } else {
          setUiZoom((prev) =>
            stepUiZoomLevel(prev, APP_UI_ZOOM_CONFIG.commandStep),
          );
          setEditorZoom((prev) =>
            stepEditorZoomLevel(prev, editorCommandStep),
          );
        }
        return;
      }

      if (isZoomOutShortcut(event)) {
        event.preventDefault();
        if (isEditorOnlyZoom) {
          setEditorZoom((prev) =>
            stepEditorZoomLevel(prev, -editorCommandStep),
          );
        } else {
          setUiZoom((prev) =>
            stepUiZoomLevel(prev, -APP_UI_ZOOM_CONFIG.commandStep),
          );
          setEditorZoom((prev) =>
            stepEditorZoomLevel(prev, -editorCommandStep),
          );
        }
        return;
      }

      if (isZoomResetShortcut(event)) {
        event.preventDefault();
        if (isEditorOnlyZoom) {
          setEditorZoom(APP_EDITOR_ZOOM_CONFIG.defaultValue);
        } else {
          setUiZoom(APP_UI_ZOOM_CONFIG.defaultValue);
          setEditorZoom(APP_EDITOR_ZOOM_CONFIG.defaultValue);
        }
        return;
      }
    }

    // Always allow terminal toggle globally, even when an editor/input has focus.
    if (isTerminalToggleShortcut(event)) {
      event.preventDefault();
      toggleTerminal();
      return;
    }

    // Quick open should be globally available and not depend on key casing.
    if (isQuickOpenShortcut(event)) {
      event.preventDefault();
      event.stopPropagation();
      focusQuickOpen();
      return;
    }

    // Let native text-editing shortcuts work in focused editors/composer
    // (Cmd/Ctrl+Z, X, C, V, A, arrow navigation, etc.)
    if (isEditableTarget(event.target)) {
      return;
    }

    const activeImageControls = getActiveImageControls();

    if (isModifierPressed) {
      if (activeImageControls && !event.altKey) {
        if (isZoomInShortcut(event)) {
          event.preventDefault();
          activeImageControls.zoomIn();
          return;
        }

        if (isZoomOutShortcut(event)) {
          event.preventDefault();
          activeImageControls.zoomOut();
          return;
        }

        if (isZoomResetShortcut(event)) {
          event.preventDefault();
          activeImageControls.resetTransform();
          return;
        }
      }
    }

    if ((event.metaKey || event.ctrlKey) && event.key === "b") {
      event.preventDefault();
      toggleSidebar();
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "j") {
      event.preventDefault();
      toggleChatBot();
    }

    if ((event.metaKey || event.ctrlKey) && event.key === ",") {
      event.preventDefault();
      toggleSettings();
    }

    if (event.key === "Escape" && isSettingsOpen) {
      event.preventDefault();
      closeSettings();
    }

    if ((event.metaKey || event.ctrlKey) && event.key === "s") {
      event.preventDefault();
      saveCurrentFile();
    }

    if ((event.metaKey || event.ctrlKey) && event.key === "d") {
      event.preventDefault();
      viewCurrentDiff();
    }

    if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
      event.preventDefault();
      if (isSplitView) {
        closeSplitView();
      } else {
        openSplitView();
      }
    }
  };
};
