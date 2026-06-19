import {
  createChatSessionStore,
  CHAT_SESSION_ACTIVE_KEY,
  CHAT_SESSION_INDEX_KEY,
  CHAT_SESSION_ITEM_PREFIX,
} from "../src/library/chatSessionStore";
import { createChatEditingTimeline } from "../src/library/chatEditingTimeline";

describe("chatSessionStore timeline persistence", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("persists timeline state with session messages", async () => {
    const store = createChatSessionStore({ disableRemoteSync: true });
    const created = await store.createSession();

    const timeline = createChatEditingTimeline();
    timeline.createCheckpoint("req-1", "stop-1", "Step 1");

    await store.persistSession(
      created.activeSessionId,
      [{ message: "hello", isUserSubmitted: true }],
      { timelineState: timeline.getStateForPersistence() },
    );

    const raw = localStorage.getItem(`${CHAT_SESSION_ITEM_PREFIX}${created.activeSessionId}`);
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw || "{}");
    expect(parsed.timelineState).toBeDefined();
    expect(Array.isArray(parsed.timelineState.checkpoints)).toBe(true);
  });

  it("restores timeline state when opening an existing session", async () => {
    const store = createChatSessionStore({ disableRemoteSync: true });
    const created = await store.createSession();

    const timeline = createChatEditingTimeline();
    timeline.createCheckpoint("req-1", "stop-1", "Step 1");

    await store.persistSession(
      created.activeSessionId,
      [{ message: "hello", isUserSubmitted: true }],
      { timelineState: timeline.getStateForPersistence() },
    );

    const reopened = await store.openSession(created.activeSessionId);
    expect(reopened.timelineState).toBeDefined();
    expect(reopened.timelineState?.checkpoints?.length).toBeGreaterThan(1);
  });

  it("bootstrap returns timeline state for active session", async () => {
    const store = createChatSessionStore({ disableRemoteSync: true });
    const created = await store.createSession();

    const timeline = createChatEditingTimeline();
    timeline.createCheckpoint("req-1", "stop-1", "Step 1");

    await store.persistSession(
      created.activeSessionId,
      [{ message: "boot", isUserSubmitted: true }],
      { timelineState: timeline.getStateForPersistence() },
    );

    localStorage.setItem(CHAT_SESSION_ACTIVE_KEY, created.activeSessionId);
    const indexRaw = localStorage.getItem(CHAT_SESSION_INDEX_KEY);
    expect(indexRaw).toBeTruthy();

    const bootstrapped = await store.bootstrap();
    expect(bootstrapped.activeSessionId).toBe(created.activeSessionId);
    expect(bootstrapped.timelineState).toBeDefined();
  });
});
