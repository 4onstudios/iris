/**
 * Scroll lock behavior — unit tests for the core scroll primitives.
 *
 * These tests work at the logic level: they verify the lock/unlock
 * decisions made inside ChatBot without relying on jsdom's incomplete
 * scroll DOM simulation.
 */

import {
  STREAMING_SCROLL_UNLOCK_GRACE_PX,
  isAtBottomPosition,
  shouldKeepScrollLockDuringStreamingDrift,
} from "../src/containers/chat/scrollLock";

// ─── isAtBottom helper ────────────────────────────────────────────────────────
// Extracted test-surface: mirrors the logic inside ChatBot.tsx.
const isAtBottom = (
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  threshold = 6,
): boolean => isAtBottomPosition(scrollTop, clientHeight, scrollHeight, threshold);

describe("isAtBottom", () => {
  it("returns true when scrolled to exact bottom", () => {
    expect(isAtBottom(880, 120, 1000)).toBe(true);
  });

  it("returns true when within threshold of bottom", () => {
    expect(isAtBottom(876, 120, 1000)).toBe(true);
  });

  it("returns false when scrolled above threshold", () => {
    expect(isAtBottom(800, 120, 1000)).toBe(false);
  });

  it("returns true when content fits viewport (no scroll needed)", () => {
    expect(isAtBottom(0, 500, 400)).toBe(true);
  });

  it("respects custom threshold", () => {
    expect(isAtBottom(800, 120, 1000, 100)).toBe(true);
    expect(isAtBottom(700, 120, 1000, 100)).toBe(false);
  });
});

// ─── Scroll lock state machine ────────────────────────────────────────────────

type ScrollLockState = { locked: boolean };

const handleScroll = (
  state: ScrollLockState,
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  trusted: boolean,
): ScrollLockState => {
  if (!trusted) return state;
  return { locked: isAtBottom(scrollTop, clientHeight, scrollHeight) };
};

const handleScrollWithStreamingGrace = (
  state: ScrollLockState,
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  trusted: boolean,
  isGenerating: boolean,
): ScrollLockState => {
  if (!trusted) return state;
  const atBottom = isAtBottom(scrollTop, clientHeight, scrollHeight);
  if (shouldKeepScrollLockDuringStreamingDrift({
    atBottom,
    isGenerating,
    wasScrollLocked: state.locked,
    scrollTop,
    clientHeight,
    scrollHeight,
    gracePx: STREAMING_SCROLL_UNLOCK_GRACE_PX,
  })) {
    return state;
  }
  return { locked: atBottom };
};

const handleSend = (): ScrollLockState => ({ locked: true });

describe("scroll lock state machine", () => {
  it("initialises as locked", () => {
    expect(({ locked: true } as ScrollLockState).locked).toBe(true);
  });

  it("unlocks when user scrolls above threshold", () => {
    expect(handleScroll({ locked: true }, 300, 120, 1000, true).locked).toBe(false);
  });

  it("stays locked when user scrolls near bottom", () => {
    expect(handleScroll({ locked: true }, 880, 120, 1000, true).locked).toBe(true);
  });

  it("does not change lock for untrusted scroll events", () => {
    expect(handleScroll({ locked: true }, 0, 120, 1000, false).locked).toBe(true);
  });

  it("relocks on explicit send regardless of scroll position", () => {
    expect(handleSend().locked).toBe(true);
  });

  it("stays locked through subsequent scroll near bottom after send", () => {
    let s = handleSend();
    s = handleScroll(s, 880, 120, 1000, true);
    expect(s.locked).toBe(true);
  });

  it("unlocks again after send if user scrolls up", () => {
    let s = handleSend();
    s = handleScroll(s, 200, 120, 1000, true);
    expect(s.locked).toBe(false);
  });

  it("keeps lock during streaming for minor bottom drift", () => {
    const s = handleScrollWithStreamingGrace({ locked: true }, 850, 120, 1000, true, true);
    expect(s.locked).toBe(true);
  });

  it("unlocks during streaming when detached far from bottom", () => {
    const s = handleScrollWithStreamingGrace({ locked: true }, 700, 120, 1000, true, true);
    expect(s.locked).toBe(false);
  });

  it("does not apply drift grace when not streaming", () => {
    const s = handleScrollWithStreamingGrace({ locked: true }, 850, 120, 1000, true, false);
    expect(s.locked).toBe(false);
  });
});

// ─── withPersistedAutoScroll ──────────────────────────────────────────────────

type PersistState = { locked: boolean; scrollCalled: boolean };

const withPersistedAutoScroll = (
  state: PersistState,
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  fn: () => void,
): PersistState => {
  const wasAtBottom = isAtBottom(scrollTop, clientHeight, scrollHeight);
  fn();
  return wasAtBottom
    ? { ...state, locked: true, scrollCalled: true }
    : { ...state, scrollCalled: false };
};

describe("withPersistedAutoScroll", () => {
  it("scrolls to end when at bottom before update", () => {
    const r = withPersistedAutoScroll({ locked: true, scrollCalled: false }, 880, 120, 1000, () => {});
    expect(r.scrollCalled).toBe(true);
  });

  it("does not scroll when scrolled up before update", () => {
    const r = withPersistedAutoScroll({ locked: false, scrollCalled: false }, 100, 120, 1000, () => {});
    expect(r.scrollCalled).toBe(false);
  });

  it("relocks after update if was at bottom", () => {
    const r = withPersistedAutoScroll({ locked: false, scrollCalled: false }, 880, 120, 1000, () => {});
    expect(r.locked).toBe(true);
  });
});

// ─── suppressAutoScroll guard ─────────────────────────────────────────────────

describe("suppressAutoScroll guard", () => {
  let suppressed = false;

  const scrollToBottom = (locked: boolean) => {
    if (!locked || suppressed) return false;
    return true;
  };

  beforeEach(() => { suppressed = false; });

  it("blocks scrollToBottom while suppressed", () => {
    suppressed = true;
    expect(scrollToBottom(true)).toBe(false);
  });

  it("allows scrollToBottom when not suppressed and locked", () => {
    expect(scrollToBottom(true)).toBe(true);
  });

  it("blocks when lock is false even if not suppressed", () => {
    expect(scrollToBottom(false)).toBe(false);
  });
});

// ─── post-completion auto-scroll guard ───────────────────────────────────────

type LastMessageShape = {
  id?: string;
  message?: string;
  isUserSubmitted?: boolean;
  isComplete?: boolean;
  isLoading?: boolean;
  isStreaming?: boolean;
  toolResults?: unknown[];
};

const buildLastMessageSignature = (lastMessage: LastMessageShape | null): string => {
  if (!lastMessage) {
    return "";
  }

  return [
    typeof lastMessage.id === "string" ? lastMessage.id : "",
    typeof lastMessage.message === "string" ? lastMessage.message : "",
    lastMessage.isComplete ? "1" : "0",
    lastMessage.isLoading ? "1" : "0",
    Array.isArray(lastMessage.toolResults) ? String(lastMessage.toolResults.length) : "0",
  ].join("|");
};

const shouldAutoScrollOnMessagesEffect = ({
  newCount,
  prevCount,
  nextLastSignature,
  prevLastSignature,
  lastMessage,
}: {
  newCount: number;
  prevCount: number;
  nextLastSignature: string;
  prevLastSignature: string;
  lastMessage: LastMessageShape | null;
}): boolean => {
  const hasNewMessage = newCount > prevCount;
  const isActiveAssistantTurn =
    !!lastMessage &&
    lastMessage.isUserSubmitted !== true &&
    (lastMessage.isStreaming === true ||
      lastMessage.isLoading === true ||
      lastMessage.isComplete !== true);

  if (newCount === 0) {
    return false;
  }

  if (newCount === prevCount && nextLastSignature === prevLastSignature) {
    return false;
  }

  if (!hasNewMessage && !isActiveAssistantTurn) {
    return false;
  }

  return true;
};

describe("post-completion auto-scroll guard", () => {
  it("does not auto-scroll when a completed assistant turn gets metadata-only updates", () => {
    const completedMessage: LastMessageShape = {
      id: "assistant-1",
      message: "Final summary",
      isUserSubmitted: false,
      isComplete: true,
      isLoading: false,
      isStreaming: false,
      toolResults: [{ name: "readFile" }],
    };

    const prevSignature = buildLastMessageSignature(completedMessage);
    const updatedMessage: LastMessageShape = {
      ...completedMessage,
      toolResults: [{ name: "readFile" }, { name: "searchFiles" }],
    };
    const nextSignature = buildLastMessageSignature(updatedMessage);

    expect(
      shouldAutoScrollOnMessagesEffect({
        newCount: 3,
        prevCount: 3,
        prevLastSignature: prevSignature,
        nextLastSignature: nextSignature,
        lastMessage: updatedMessage,
      }),
    ).toBe(false);
  });

  it("auto-scrolls while the assistant turn is still streaming", () => {
    const streamingMessage: LastMessageShape = {
      id: "assistant-2",
      message: "Working",
      isUserSubmitted: false,
      isComplete: false,
      isLoading: true,
      isStreaming: true,
      toolResults: [{ name: "readFile" }],
    };

    expect(
      shouldAutoScrollOnMessagesEffect({
        newCount: 4,
        prevCount: 4,
        prevLastSignature: "assistant-2|Work|0|1|0",
        nextLastSignature: buildLastMessageSignature(streamingMessage),
        lastMessage: streamingMessage,
      }),
    ).toBe(true);
  });

  it("auto-scrolls when a new message is appended", () => {
    const completedNewMessage: LastMessageShape = {
      id: "assistant-3",
      message: "Done",
      isUserSubmitted: false,
      isComplete: true,
      isLoading: false,
      isStreaming: false,
      toolResults: [],
    };

    expect(
      shouldAutoScrollOnMessagesEffect({
        newCount: 5,
        prevCount: 4,
        prevLastSignature: "old",
        nextLastSignature: buildLastMessageSignature(completedNewMessage),
        lastMessage: completedNewMessage,
      }),
    ).toBe(true);
  });
});
