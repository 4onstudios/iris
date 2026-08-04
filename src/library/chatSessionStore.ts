import type { TimelineState } from "./chatEditingTimeline";
import { getWorkspaceRoot } from "./workspaceIdentity";

export const LEGACY_CHAT_HISTORY_KEY = "iris_conversation_history";
export const CHAT_SESSION_INDEX_KEY = "iris_chat_sessions_index_v1";
export const CHAT_SESSION_ACTIVE_KEY = "iris_chat_sessions_active_v1";
export const CHAT_SESSION_ITEM_PREFIX = "iris_chat_session_v1:";

const CHAT_SESSION_SCHEMA_VERSION = 1;
const MAX_SESSION_TITLE_LENGTH = 72;

export type ChatSessionStorageScope = "workspace" | "global";

export type StoredChatMessage = Record<string, unknown>;

export type ChatSessionSummary = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  remoteSyncedAt?: number;
};

type ChatSessionDocument = {
  version: number;
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: StoredChatMessage[];
  timelineState?: TimelineState;
  remoteSyncedAt?: number;
};

type ChatSessionIndex = {
  version: number;
  sessions: ChatSessionSummary[];
};

type BootstrapResult = {
  activeSessionId: string;
  sessions: ChatSessionSummary[];
  messages: StoredChatMessage[];
  timelineState?: TimelineState;
};

type OpenResult = {
  activeSessionId: string;
  sessions: ChatSessionSummary[];
  messages: StoredChatMessage[];
  timelineState?: TimelineState;
};

type DeleteResult = {
  activeSessionId: string | null;
  sessions: ChatSessionSummary[];
  messages: StoredChatMessage[];
  timelineState?: TimelineState;
};

type PersistResult = {
  sessions: ChatSessionSummary[];
};

export type ChatSessionRemotePayload = {
  id: string;
  title?: string;
  updatedAt?: number;
  createdAt?: number;
  messages: StoredChatMessage[];
};

export type ChatSessionRemoteAdapter = {
  openSession: (sessionId: string) => Promise<ChatSessionRemotePayload | null>;
  saveSession: (session: ChatSessionRemotePayload) => Promise<{ syncedAt?: number } | null>;
  deleteSession: (sessionId: string) => Promise<boolean>;
};

export type ChatSessionStore = {
  bootstrap: () => Promise<BootstrapResult>;
  createSession: () => Promise<OpenResult>;
  openSession: (sessionId: string, options?: { preferRemote?: boolean }) => Promise<OpenResult>;
  persistSession: (
    sessionId: string,
    messages: StoredChatMessage[],
    options?: { timelineState?: TimelineState },
  ) => Promise<PersistResult>;
  deleteSession: (sessionId: string) => Promise<DeleteResult>;
  clearAllLocal: () => void;
};

type StoreOptions = {
  remoteAdapter?: ChatSessionRemoteAdapter;
  disableRemoteSync?: boolean;
  storageScope?: ChatSessionStorageScope;
};

const now = () => Date.now();

const normalizeWorkspaceKeySegment = (value: string | null | undefined) => {
  if (!value) {
    return "default";
  }

  const normalized = String(value).trim();
  if (!normalized) {
    return "default";
  }

  return normalized
    .replace(/\\/g, "/")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "workspace";
};

const getWorkspaceScopedStorageKey = (key: string) => {
  const workspaceRoot = getWorkspaceRoot({ preferDesktopRoot: true, allowVirtualRoot: true });
  const workspaceSegment = normalizeWorkspaceKeySegment(workspaceRoot);
  return `${key}:${workspaceSegment}`;
};

const getStorageKeyForScope = (key: string, storageScope: ChatSessionStorageScope) =>
  storageScope === "global" ? key : getWorkspaceScopedStorageKey(key);

const makeSessionId = () => {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  return `session-${now()}-${Math.random().toString(16).slice(2, 10)}`;
};

const getSessionStorageKey = (
  sessionId: string,
  storageScope: ChatSessionStorageScope,
) => {
  if (storageScope === "global") {
    return `${CHAT_SESSION_ITEM_PREFIX}${sessionId}`;
  }

  const workspaceKey = normalizeWorkspaceKeySegment(
    getWorkspaceRoot({ preferDesktopRoot: true, allowVirtualRoot: true }),
  );
  return `${CHAT_SESSION_ITEM_PREFIX}${sessionId}:${workspaceKey}`;
};

const firstNonEmptyString = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const deriveSessionTitle = (messages: StoredChatMessage[]) => {
  for (const message of messages) {
    const candidate = message?.isUserSubmitted
      ? firstNonEmptyString(message?.message)
      : null;

    if (candidate) {
      return candidate.length <= MAX_SESSION_TITLE_LENGTH
        ? candidate
        : `${candidate.slice(0, MAX_SESSION_TITLE_LENGTH - 1)}...`;
    }
  }

  return "New Chat";
};

const readJson = <T>(key: string, fallback: T): T => {
  if (typeof window === "undefined") {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }

    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const writeJson = (key: string, value: unknown) => {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Best-effort local persistence; errors are handled by caller logging.
  }
};

const removeLocalStorageItem = (key: string) => {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore cleanup errors.
  }
};

const normalizeIndex = (index: ChatSessionIndex): ChatSessionSummary[] => {
  if (!index || index.version !== CHAT_SESSION_SCHEMA_VERSION || !Array.isArray(index.sessions)) {
    return [];
  }

  return index.sessions
    .filter((session) => typeof session?.id === "string" && session.id.length > 0)
    .map((session) => ({
      id: session.id,
      title: firstNonEmptyString(session.title) || "New Chat",
      createdAt: typeof session.createdAt === "number" ? session.createdAt : now(),
      updatedAt: typeof session.updatedAt === "number" ? session.updatedAt : now(),
      messageCount: typeof session.messageCount === "number" ? session.messageCount : 0,
      remoteSyncedAt:
        typeof session.remoteSyncedAt === "number" ? session.remoteSyncedAt : undefined,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
};

const loadIndex = (storageScope: ChatSessionStorageScope) => {
  const index = readJson<ChatSessionIndex>(getStorageKeyForScope(CHAT_SESSION_INDEX_KEY, storageScope), {
    version: CHAT_SESSION_SCHEMA_VERSION,
    sessions: [],
  });

  return normalizeIndex(index);
};

const saveIndex = (sessions: ChatSessionSummary[], storageScope: ChatSessionStorageScope) => {
  writeJson(getStorageKeyForScope(CHAT_SESSION_INDEX_KEY, storageScope), {
    version: CHAT_SESSION_SCHEMA_VERSION,
    sessions: sessions.sort((a, b) => b.updatedAt - a.updatedAt),
  } satisfies ChatSessionIndex);
};

const loadSessionDocument = (
  sessionId: string,
  storageScope: ChatSessionStorageScope,
): ChatSessionDocument | null => {
  const doc = readJson<ChatSessionDocument | null>(
    getSessionStorageKey(sessionId, storageScope),
    null,
  );

  if (!doc || doc.version !== CHAT_SESSION_SCHEMA_VERSION) {
    return null;
  }

  if (!Array.isArray(doc.messages)) {
    return null;
  }

  return {
    ...doc,
    title: firstNonEmptyString(doc.title) || "New Chat",
    createdAt: typeof doc.createdAt === "number" ? doc.createdAt : now(),
    updatedAt: typeof doc.updatedAt === "number" ? doc.updatedAt : now(),
  };
};

const saveSessionDocument = (doc: ChatSessionDocument, storageScope: ChatSessionStorageScope) => {
  writeJson(getSessionStorageKey(doc.id, storageScope), doc);
};

const buildSummaryFromDocument = (doc: ChatSessionDocument): ChatSessionSummary => ({
  id: doc.id,
  title: doc.title,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
  messageCount: doc.messages.length,
  remoteSyncedAt: doc.remoteSyncedAt,
});

const upsertSummary = (
  sessions: ChatSessionSummary[],
  summary: ChatSessionSummary,
  storageScope: ChatSessionStorageScope,
) => {
  const remaining = sessions.filter((session) => session.id !== summary.id);
  const next = [summary, ...remaining].sort((a, b) => b.updatedAt - a.updatedAt);
  saveIndex(next, storageScope);
  return next;
};

const createEmptySessionDocument = (): ChatSessionDocument => {
  const timestamp = now();
  return {
    version: CHAT_SESSION_SCHEMA_VERSION,
    id: makeSessionId(),
    title: "New Chat",
    createdAt: timestamp,
    updatedAt: timestamp,
    messages: [],
  };
};

const writeActiveSessionId = (sessionId: string, storageScope: ChatSessionStorageScope) => {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(getStorageKeyForScope(CHAT_SESSION_ACTIVE_KEY, storageScope), sessionId);
};

const readActiveSessionId = (storageScope: ChatSessionStorageScope) => {
  if (typeof window === "undefined") {
    return null;
  }

  const sessionId = window.localStorage.getItem(
    getStorageKeyForScope(CHAT_SESSION_ACTIVE_KEY, storageScope),
  );
  return sessionId && sessionId.length > 0 ? sessionId : null;
};

const clearActiveSessionId = (storageScope: ChatSessionStorageScope) => {
  removeLocalStorageItem(getStorageKeyForScope(CHAT_SESSION_ACTIVE_KEY, storageScope));
};

const toSessionPayload = (doc: ChatSessionDocument): ChatSessionRemotePayload => ({
  id: doc.id,
  title: doc.title,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
  messages: doc.messages,
});

export const clearLocalChatSessionStorage = (storageScope?: ChatSessionStorageScope) => {
  const storageScopes: ChatSessionStorageScope[] = storageScope ? [storageScope] : ["workspace", "global"];

  storageScopes.forEach((scope) => {
    const sessions = loadIndex(scope);
    sessions.forEach((session) => removeLocalStorageItem(getSessionStorageKey(session.id, scope)));
    removeLocalStorageItem(getStorageKeyForScope(CHAT_SESSION_INDEX_KEY, scope));
    removeLocalStorageItem(getStorageKeyForScope(CHAT_SESSION_ACTIVE_KEY, scope));
  });

  removeLocalStorageItem(LEGACY_CHAT_HISTORY_KEY);
};

export const createHttpChatSessionRemoteAdapter = (options: {
  resolveSessionUrl: (sessionId: string) => string;
  getHeaders?: () => Record<string, string>;
}): ChatSessionRemoteAdapter => {
  const { resolveSessionUrl, getHeaders } = options;

  return {
    async openSession(sessionId) {
      try {
        const response = await fetch(resolveSessionUrl(sessionId), {
          method: "GET",
          headers: getHeaders?.(),
        });

        if (!response.ok) {
          return null;
        }

        const payload = (await response.json()) as ChatSessionRemotePayload;
        if (!payload || !Array.isArray(payload.messages)) {
          return null;
        }

        return payload;
      } catch {
        return null;
      }
    },

    async saveSession(session) {
      try {
        const response = await fetch(resolveSessionUrl(session.id), {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(getHeaders?.() || {}),
          },
          body: JSON.stringify(session),
        });

        if (!response.ok) {
          return null;
        }

        const payload = (await response.json().catch(() => null)) as
          | { syncedAt?: number }
          | null;
        return payload;
      } catch {
        return null;
      }
    },

    async deleteSession(sessionId) {
      try {
        const response = await fetch(resolveSessionUrl(sessionId), {
          method: "DELETE",
          headers: getHeaders?.(),
        });

        return response.ok;
      } catch {
        return false;
      }
    },
  };
};

export const createChatSessionStore = (options: StoreOptions = {}): ChatSessionStore => {
  const { remoteAdapter, disableRemoteSync = false, storageScope = "workspace" } = options;

  const canUseRemote = !disableRemoteSync && !!remoteAdapter;

  const persistDocument = async (doc: ChatSessionDocument) => {
    saveSessionDocument(doc, storageScope);
    let sessions = upsertSummary(loadIndex(storageScope), buildSummaryFromDocument(doc), storageScope);

    if (canUseRemote && remoteAdapter) {
      const sync = await remoteAdapter.saveSession(toSessionPayload(doc));
      if (sync?.syncedAt) {
        const syncedDoc = { ...doc, remoteSyncedAt: sync.syncedAt };
        saveSessionDocument(syncedDoc, storageScope);
        sessions = upsertSummary(
          loadIndex(storageScope),
          buildSummaryFromDocument(syncedDoc),
          storageScope,
        );
      }
    }

    return sessions;
  };

  const migrateLegacyHistoryIfNeeded = async () => {
    const existingSessions = loadIndex(storageScope);
    if (existingSessions.length > 0) {
      return existingSessions;
    }

    const legacyMessages = readJson<StoredChatMessage[] | null>(LEGACY_CHAT_HISTORY_KEY, null);
    if (!Array.isArray(legacyMessages) || legacyMessages.length === 0) {
      return existingSessions;
    }

    const migrated = createEmptySessionDocument();
    migrated.messages = legacyMessages;
    migrated.title = deriveSessionTitle(legacyMessages);
    migrated.updatedAt = now();

    await persistDocument(migrated);
    writeActiveSessionId(migrated.id, storageScope);
    removeLocalStorageItem(LEGACY_CHAT_HISTORY_KEY);
    return loadIndex(storageScope);
  };

  const openLocalDocument = async (sessionId: string): Promise<ChatSessionDocument | null> => {
    const existing = loadSessionDocument(sessionId, storageScope);
    if (existing) {
      return existing;
    }

    return null;
  };

  return {
    async bootstrap() {
      const sessionsAfterMigration = await migrateLegacyHistoryIfNeeded();
      const sessions = sessionsAfterMigration.length > 0
        ? sessionsAfterMigration
        : (() => {
            const initial = createEmptySessionDocument();
            saveSessionDocument(initial, storageScope);
            const nextSessions = upsertSummary([], buildSummaryFromDocument(initial), storageScope);
            writeActiveSessionId(initial.id, storageScope);
            return nextSessions;
          })();

      const preferredActive = readActiveSessionId(storageScope);
      const activeSessionId =
        preferredActive && sessions.some((session) => session.id === preferredActive)
          ? preferredActive
          : sessions[0].id;

      const opened = await this.openSession(activeSessionId, { preferRemote: true });
      return opened;
    },

    async createSession() {
      const doc = createEmptySessionDocument();
      saveSessionDocument(doc, storageScope);
      const sessions = upsertSummary(
        loadIndex(storageScope),
        buildSummaryFromDocument(doc),
        storageScope,
      );
      writeActiveSessionId(doc.id, storageScope);

      return {
        activeSessionId: doc.id,
        sessions,
        messages: [],
        timelineState: undefined,
      };
    },

    async openSession(sessionId, options) {
      const preferRemote = options?.preferRemote ?? false;
      let localDoc = await openLocalDocument(sessionId);

      if (preferRemote && canUseRemote && remoteAdapter) {
        const remoteDoc = await remoteAdapter.openSession(sessionId);
        if (remoteDoc && Array.isArray(remoteDoc.messages)) {
          const localUpdatedAt = localDoc?.updatedAt ?? 0;
          const remoteUpdatedAt = typeof remoteDoc.updatedAt === "number" ? remoteDoc.updatedAt : now();

          if (!localDoc || remoteUpdatedAt >= localUpdatedAt) {
            const merged: ChatSessionDocument = {
              version: CHAT_SESSION_SCHEMA_VERSION,
              id: sessionId,
              title: firstNonEmptyString(remoteDoc.title) || deriveSessionTitle(remoteDoc.messages),
              createdAt:
                typeof remoteDoc.createdAt === "number"
                  ? remoteDoc.createdAt
                  : localDoc?.createdAt ?? now(),
              updatedAt: remoteUpdatedAt,
              messages: remoteDoc.messages,
            };
            saveSessionDocument(merged, storageScope);
            localDoc = merged;
          }
        }
      }

      if (!localDoc) {
        localDoc = createEmptySessionDocument();
        localDoc.id = sessionId;
        saveSessionDocument(localDoc, storageScope);
      }

      writeActiveSessionId(localDoc.id, storageScope);
      const sessions = upsertSummary(
        loadIndex(storageScope),
        buildSummaryFromDocument(localDoc),
        storageScope,
      );

      return {
        activeSessionId: localDoc.id,
        sessions,
        messages: localDoc.messages,
        timelineState: localDoc.timelineState,
      };
    },

    async persistSession(sessionId, messages, options) {
      const existing = loadSessionDocument(sessionId, storageScope);
      const current = existing || {
        ...createEmptySessionDocument(),
        id: sessionId,
      };

      const normalizedMessages = Array.isArray(messages) ? messages : [];
      const updatedDoc: ChatSessionDocument = {
        ...current,
        title: deriveSessionTitle(normalizedMessages),
        updatedAt: now(),
        messages: normalizedMessages,
        timelineState:
          options && Object.prototype.hasOwnProperty.call(options, "timelineState")
            ? options.timelineState
            : current.timelineState,
      };

      const sessions = await persistDocument(updatedDoc);
      return { sessions };
    },

    async deleteSession(sessionId) {
      removeLocalStorageItem(getSessionStorageKey(sessionId, storageScope));

      const remainingSessions = loadIndex(storageScope).filter((session) => session.id !== sessionId);
      saveIndex(remainingSessions, storageScope);

      if (canUseRemote && remoteAdapter) {
        void remoteAdapter.deleteSession(sessionId);
      }

      const preferredActive = readActiveSessionId(storageScope);
      const nextActiveSessionId =
        preferredActive && preferredActive !== sessionId
          ? preferredActive
          : remainingSessions[0]?.id;

      if (nextActiveSessionId) {
        return this.openSession(nextActiveSessionId, { preferRemote: true });
      }

      clearActiveSessionId(storageScope);
      return {
        activeSessionId: null,
        sessions: [],
        messages: [],
        timelineState: undefined,
      };
    },

    clearAllLocal() {
      clearLocalChatSessionStorage(storageScope);
    },
  };
};
