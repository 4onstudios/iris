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

type PendingOpenDiffTab = {
  payload: OpenDiffTabBridgePayload;
  queuedAt: number;
  retainedTextSize: number;
};

const PENDING_OPEN_DIFF_TTL_MS = 10_000;
const MAX_PENDING_OPEN_DIFFS = 25;
const MAX_PENDING_OPEN_DIFF_TEXT_SIZE = 4 * 1024 * 1024;
const MAX_PENDING_OPEN_DIFF_SCAN_NODES = 10_000;

let openDiffTabHandler: OpenDiffTabHandler | null = null;
const pendingOpenDiffTabs: PendingOpenDiffTab[] = [];
let pendingOpenDiffTextSize = 0;
let pendingOpenDiffExpiryTimer: ReturnType<typeof setTimeout> | null = null;

const getRetainedTextSize = (payload: OpenDiffTabBridgePayload): number => {
  const pending: unknown[] = [payload];
  const visited = new WeakSet<object>();
  let retainedTextSize = 0;
  let scannedNodes = 0;

  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === "string") {
      retainedTextSize += value.length;
      if (retainedTextSize > MAX_PENDING_OPEN_DIFF_TEXT_SIZE) {
        return retainedTextSize;
      }
      continue;
    }

    if (!value || typeof value !== "object" || visited.has(value)) {
      continue;
    }

    visited.add(value);
    scannedNodes += 1;
    if (scannedNodes > MAX_PENDING_OPEN_DIFF_SCAN_NODES) {
      return MAX_PENDING_OPEN_DIFF_TEXT_SIZE + 1;
    }

    pending.push(...Object.values(value));
  }

  return retainedTextSize;
};

const clearPendingOpenDiffExpiryTimer = (): void => {
  if (pendingOpenDiffExpiryTimer !== null) {
    clearTimeout(pendingOpenDiffExpiryTimer);
    pendingOpenDiffExpiryTimer = null;
  }
};

const removeOldestPendingOpenDiff = (): PendingOpenDiffTab | undefined => {
  const removed = pendingOpenDiffTabs.shift();
  if (removed) {
    pendingOpenDiffTextSize -= removed.retainedTextSize;
  }
  return removed;
};

const expirePendingOpenDiffTabs = (): void => {
  const cutoff = Date.now() - PENDING_OPEN_DIFF_TTL_MS;
  let expiredCount = 0;

  while (pendingOpenDiffTabs[0]?.queuedAt <= cutoff) {
    removeOldestPendingOpenDiff();
    expiredCount += 1;
  }

  if (expiredCount > 0) {
    console.warn(`[diff-bridge] discarded ${expiredCount} expired openDiffTab payload(s)`);
  }

  clearPendingOpenDiffExpiryTimer();
  const next = pendingOpenDiffTabs[0];
  if (next) {
    const delay = Math.max(0, next.queuedAt + PENDING_OPEN_DIFF_TTL_MS - Date.now());
    pendingOpenDiffExpiryTimer = setTimeout(expirePendingOpenDiffTabs, delay);
  }
};

export const setOpenDiffTabHandler = (handler: OpenDiffTabHandler | null): void => {
  openDiffTabHandler = handler;
  console.log("[DIFF-TRACE] openDiffTab handler", {
    registered: Boolean(handler),
    queued: pendingOpenDiffTabs.length,
  });

  if (!handler) {
    return;
  }

  expirePendingOpenDiffTabs();
  if (pendingOpenDiffTabs.length === 0) {
    return;
  }

  clearPendingOpenDiffExpiryTimer();
  const pending = pendingOpenDiffTabs.splice(0, pendingOpenDiffTabs.length);
  pendingOpenDiffTextSize = 0;
  pending.forEach(({ payload }) => {
    void handler(payload);
  });
};

export const openDiffTab = (payload: OpenDiffTabBridgePayload): void => {
  console.log("[DIFF-TRACE] openDiffTab called", {
    filePath: payload.filePath,
    hasOriginal: typeof payload.originalContent === "string",
    hasModified: typeof payload.modifiedContent === "string",
    diffLength: typeof payload.diffContent === "string" ? payload.diffContent.length : 0,
    hasHandler: Boolean(openDiffTabHandler),
  });
  if (!openDiffTabHandler) {
    const retainedTextSize = getRetainedTextSize(payload);
    if (retainedTextSize > MAX_PENDING_OPEN_DIFF_TEXT_SIZE) {
      console.warn("[diff-bridge] openDiffTab payload too large to queue before handler registration");
      return;
    }

    let evictedCount = 0;
    while (
      pendingOpenDiffTabs.length >= MAX_PENDING_OPEN_DIFFS ||
      pendingOpenDiffTextSize + retainedTextSize > MAX_PENDING_OPEN_DIFF_TEXT_SIZE
    ) {
      removeOldestPendingOpenDiff();
      evictedCount += 1;
    }

    if (evictedCount > 0) {
      console.warn(`[diff-bridge] evicted ${evictedCount} queued openDiffTab payload(s)`);
    }

    console.warn("[diff-bridge] openDiffTab queued before handler registered");
    pendingOpenDiffTabs.push({ payload, queuedAt: Date.now(), retainedTextSize });
    pendingOpenDiffTextSize += retainedTextSize;
    if (pendingOpenDiffTabs.length === 1) {
      pendingOpenDiffExpiryTimer = setTimeout(
        expirePendingOpenDiffTabs,
        PENDING_OPEN_DIFF_TTL_MS,
      );
    }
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
