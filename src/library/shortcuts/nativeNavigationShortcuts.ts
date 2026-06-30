import { isEditableTarget } from "./editableTarget";
import type { NavShortcutHandlerOptions } from "./types";

export const createNativeNavKeydownHandler = ({
  navigateBack,
  navigateForward,
}: NavShortcutHandlerOptions) => {
  return (event: KeyboardEvent) => {
    if (isEditableTarget(event.target)) {
      return;
    }

    const isBackShortcut =
      (event.metaKey && !event.shiftKey && event.key === "[") ||
      (event.altKey && event.key === "ArrowLeft");
    const isForwardShortcut =
      (event.metaKey && event.shiftKey && event.key === "[") ||
      (event.metaKey && !event.shiftKey && event.key === "]") ||
      (event.altKey && event.key === "ArrowRight");

    if (isBackShortcut) {
      event.preventDefault();
      navigateBack();
      return;
    }

    if (isForwardShortcut) {
      event.preventDefault();
      navigateForward();
    }
  };
};

export const createNativeNavMouseHandler = ({
  navigateBack,
  navigateForward,
}: NavShortcutHandlerOptions) => {
  return (event: MouseEvent) => {
    if (event.button === 3) {
      event.preventDefault();
      navigateBack();
      return;
    }

    if (event.button === 4) {
      event.preventDefault();
      navigateForward();
    }
  };
};
