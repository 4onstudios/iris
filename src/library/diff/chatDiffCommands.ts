import {
  createAcceptCloseDiffPayload,
  createUndoCloseDiffPayload,
  type CloseDiffTabCompletion,
  type PendingFileChange,
} from "./closeDiffTabUndo";
import { closeDiffTab } from "./diffEventBridge";

export const dispatchKeepFileChange = (
  change: PendingFileChange,
  onComplete: (result: CloseDiffTabCompletion) => void,
): void => {
  closeDiffTab(createAcceptCloseDiffPayload(change, onComplete));
};

export const dispatchUndoFileChange = (
  change: PendingFileChange,
  onComplete: (result: CloseDiffTabCompletion) => void,
): void => {
  closeDiffTab(createUndoCloseDiffPayload(change, onComplete));
};
