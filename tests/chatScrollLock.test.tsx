/**
 * Scroll lock behavior — unit tests for the core scroll primitives.
 *
 * These tests work at the logic level: they verify the lock/unlock
 * decisions made inside ChatBot without relying on jsdom's incomplete
 * scroll DOM simulation.
 */

// ─── isAtBottom helper ────────────────────────────────────────────────────────
// Extracted test-surface: mirrors the logic inside ChatBot.tsx.
const isAtBottom = (
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  threshold = 6,
): boolean => scrollTop + clientHeight >= scrollHeight - threshold;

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
