/**
 * Diff Event Bridge — direct function dispatch replacing event-bus emits for
 * OPEN_DIFF_TAB, CLOSE_DIFF_TAB, and CLEAR_ALL_DIFFS.
 *
 * App.tsx registers the real handlers on mount; all other modules call the
 * exported functions directly instead of emitting events.
 */

import type {
  CloseDiffTabAcceptPayload,
  CloseDiffTabUndoPayload,
} from "./closeDiffTabUndo";

// ── OPEN_DIFF_TAB ──────────────────────────────────────────────────────────

export type OpenDiffTabBridgePayload = {
  filePath?: string;
  originalContent?: string;
  modifiedContent?: string;
  defaultContent?: string;
  fileExisted?: boolean;
  readOnly?: boolean;
  source?: string;
  session?: unknown;
  onAccept?: ((payload?: unknown) => void) | null | undefined;
  onReject?: ((payload?: unknown) => void) | null | undefined;
  diffContent?: string;
  linesAdded?: number;
  linesRemoved?: number;
  diffKey?: string;
};

type OpenDiffTabHandler = (payload: OpenDiffTabBridgePayload) => void | Promise<void>;

let openDiffTabHandler: OpenDiffTabHandler | null = null;
const pendingOpenDiffTabs: OpenDiffTabBridgePayload[] = [];

export const setOpenDiffTabHandler = (handler: OpenDiffTabHandler | null): void => {
  openDiffTabHandler = handler;

  if (!handler || pendingOpenDiffTabs.length === 0) {
    return;
  }

  const pending = pendingOpenDiffTabs.splice(0, pendingOpenDiffTabs.length);
  pending.forEach((payload) => {
    void handler(payload);
  });
};

export const openDiffTab = (payload: OpenDiffTabBridgePayload): void => {
  if (!openDiffTabHandler) {
    pendingOpenDiffTabs.push(payload);
    return;
  }
  void openDiffTabHandler(payload);
};

// ── CLOSE_DIFF_TAB ─────────────────────────────────────────────────────────

type CloseDiffTabHandler = (
  payload: CloseDiffTabUndoPayload | CloseDiffTabAcceptPayload,
) => void | Promise<void>;

let closeDiffTabHandler: CloseDiffTabHandler | null = null;

export const setCloseDiffTabHandler = (handler: CloseDiffTabHandler | null): void => {
  closeDiffTabHandler = handler;
};

export const closeDiffTab = (
  payload: CloseDiffTabUndoPayload | CloseDiffTabAcceptPayload,
): void => {
  if (!closeDiffTabHandler) {
    payload.onComplete({
      success: false,
      filePath: payload.filePath,
      reason: "close-diff-handler-unavailable",
    });
    return;
  }
  void closeDiffTabHandler(payload);
};

// ── CLEAR_ALL_DIFFS ────────────────────────────────────────────────────────

type ClearAllDiffsHandler = () => void;

let clearAllDiffsHandler: ClearAllDiffsHandler | null = null;

export const setClearAllDiffsHandler = (handler: ClearAllDiffsHandler | null): void => {
  clearAllDiffsHandler = handler;
};

export const clearAllDiffs = (): void => {
  if (!clearAllDiffsHandler) {
    console.warn("[diff-bridge] clearAllDiffs called before handler registered");
    return;
  }
  clearAllDiffsHandler();
};
