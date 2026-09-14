import {
  createChatSessionStore,
  CHAT_SESSION_ACTIVE_KEY,
  CHAT_SESSION_INDEX_KEY,
  CHAT_SESSION_ITEM_PREFIX,
  clearLocalChatSessionStorage,
} from "../src/library/chatSessionStore";
import { createChatEditingTimeline } from "../src/library/chatEditingTimeline";

const findScopedStorageKey = (baseKey: string): string | null => {
  const exact = localStorage.getItem(baseKey);
  if (exact !== null) {
    return baseKey;
  }

  const keys = Object.keys(localStorage);
  return keys.find((key) => key.startsWith(`${baseKey}:`)) || null;
};

const findSessionItemStorageKey = (sessionId: string): string | null => {
  const keys = Object.keys(localStorage);
  return (
    keys.find((key) => key === `${CHAT_SESSION_ITEM_PREFIX}${sessionId}`)
    || keys.find((key) => key.startsWith(`${CHAT_SESSION_ITEM_PREFIX}${sessionId}:`))
    || null
  );
};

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

    const itemKey = findSessionItemStorageKey(created.activeSessionId);
    expect(itemKey).toBeTruthy();
    const raw = itemKey ? localStorage.getItem(itemKey) : null;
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

    const activeKey = findScopedStorageKey(CHAT_SESSION_ACTIVE_KEY) || CHAT_SESSION_ACTIVE_KEY;
    localStorage.setItem(activeKey, created.activeSessionId);
    const indexKey = findScopedStorageKey(CHAT_SESSION_INDEX_KEY);
    const indexRaw = indexKey ? localStorage.getItem(indexKey) : null;
    expect(indexRaw).toBeTruthy();

    const bootstrapped = await store.bootstrap();
    expect(bootstrapped.activeSessionId).toBe(created.activeSessionId);
    expect(bootstrapped.timelineState).toBeDefined();
  });

  it("createSession completes even when localStorage.setItem throws QuotaExceededError", async () => {
    const store = createChatSessionStore({ disableRemoteSync: true });

    const setItemSpy = jest
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      });

    try {
      const created = await store.createSession();
      expect(created.activeSessionId).toBeTruthy();
      expect(created.sessions).toHaveLength(1);
      expect(created.sessions[0].id).toBe(created.activeSessionId);
      expect(created.messages).toEqual([]);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("bootstrap completes even when localStorage.setItem throws QuotaExceededError", async () => {
    const store = createChatSessionStore({ disableRemoteSync: true });

    const setItemSpy = jest
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      });

    try {
      const bootstrapped = await store.bootstrap();
      expect(bootstrapped.activeSessionId).toBeTruthy();
      expect(bootstrapped.messages).toEqual([]);
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it("clears both workspace and global chat session storage when called without a scope", () => {
    const workspaceSessionId = "workspace-session";
    const globalSessionId = "global-session";

    (window as any).workspaceRoot = "/workspace/iris";

    localStorage.setItem(
      CHAT_SESSION_INDEX_KEY,
      JSON.stringify({
        version: 1,
        sessions: [{ id: globalSessionId, title: "Global", createdAt: 1, updatedAt: 1, messageCount: 1 }],
      }),
    );
    localStorage.setItem(CHAT_SESSION_ACTIVE_KEY, globalSessionId);
    localStorage.setItem(
      `${CHAT_SESSION_ITEM_PREFIX}${globalSessionId}`,
      JSON.stringify({ version: 1, id: globalSessionId, title: "Global", createdAt: 1, updatedAt: 1, messages: [] }),
    );

    localStorage.setItem(
      `${CHAT_SESSION_INDEX_KEY}:workspace-iris`,
      JSON.stringify({
        version: 1,
        sessions: [{ id: workspaceSessionId, title: "Workspace", createdAt: 2, updatedAt: 2, messageCount: 1 }],
      }),
    );
    localStorage.setItem(`${CHAT_SESSION_ACTIVE_KEY}:workspace-iris`, workspaceSessionId);
    localStorage.setItem(
      `${CHAT_SESSION_ITEM_PREFIX}${workspaceSessionId}:workspace-iris`,
      JSON.stringify({ version: 1, id: workspaceSessionId, title: "Workspace", createdAt: 2, updatedAt: 2, messages: [] }),
    );

    clearLocalChatSessionStorage();

    expect(localStorage.getItem(CHAT_SESSION_INDEX_KEY)).toBeNull();
    expect(localStorage.getItem(CHAT_SESSION_ACTIVE_KEY)).toBeNull();
    expect(localStorage.getItem(`${CHAT_SESSION_ITEM_PREFIX}${globalSessionId}`)).toBeNull();
    expect(localStorage.getItem(`${CHAT_SESSION_INDEX_KEY}:workspace-iris`)).toBeNull();
    expect(localStorage.getItem(`${CHAT_SESSION_ACTIVE_KEY}:workspace-iris`)).toBeNull();
    expect(localStorage.getItem(`${CHAT_SESSION_ITEM_PREFIX}${workspaceSessionId}:workspace-iris`)).toBeNull();
  });
});
