import type { ChatSessionSummary } from "../../library/chatSessionStore";
import type { TimelineState } from "../../library/chatEditingTimeline";
import type { AnyRecord } from "./toolProgress";

type SessionResultLike = {
  activeSessionId: string | null;
  sessions: ChatSessionSummary[];
  messages: AnyRecord[];
  timelineState?: TimelineState;
};

type ApplySessionResultParams = {
  result: SessionResultLike;
  setActiveChatSessionId: (value: string | null) => void;
  setSelectedChatSessionId: (value: string | null) => void;
  setChatSessionSummaries: (value: ChatSessionSummary[]) => void;
  setMessages: (value: AnyRecord[]) => void;
  restoreTimelineState: (timelineState?: TimelineState) => void;
  resetChatEditingUi: () => void;
};

export const applySessionResultToView = ({
  result,
  setActiveChatSessionId,
  setSelectedChatSessionId,
  setChatSessionSummaries,
  setMessages,
  restoreTimelineState,
  resetChatEditingUi,
}: ApplySessionResultParams): void => {
  setActiveChatSessionId(result.activeSessionId);
  setSelectedChatSessionId(result.activeSessionId);
  setChatSessionSummaries(result.sessions);
  setMessages(result.messages);
  restoreTimelineState(result.timelineState);
  resetChatEditingUi();
};

type OpenChatSessionParams = {
  store: AnyRecord | null;
  sessionId: string;
  onApplyResult: (result: SessionResultLike) => void;
};

export const openChatSessionAction = async ({
  store,
  sessionId,
  onApplyResult,
}: OpenChatSessionParams): Promise<void> => {
  if (!store || !sessionId) {
    return;
  }

  const result = (await store.openSession(sessionId, {
    preferRemote: true,
  })) as SessionResultLike;

  onApplyResult(result);
};

type CreateChatSessionParams = {
  store: AnyRecord | null;
  onApplyResult: (result: SessionResultLike) => void;
};

export const createChatSessionAction = async ({
  store,
  onApplyResult,
}: CreateChatSessionParams): Promise<void> => {
  if (!store) {
    return;
  }

  const result = (await store.createSession()) as SessionResultLike;
  onApplyResult(result);
};

type DeleteChatSessionParams = {
  store: AnyRecord | null;
  targetSessionId: string | null;
  chatSessionSummaries: ChatSessionSummary[];
  confirmDelete: (title: string) => Promise<boolean>;
  onApplyResult: (result: SessionResultLike) => void;
};

export const deleteChatSessionAction = async ({
  store,
  targetSessionId,
  chatSessionSummaries,
  confirmDelete,
  onApplyResult,
}: DeleteChatSessionParams): Promise<void> => {
  if (!store || !targetSessionId) {
    return;
  }

  const selectedSession = chatSessionSummaries.find(
    (session) => session.id === targetSessionId,
  );
  const title = selectedSession?.title || "this chat session";

  const confirmed = await confirmDelete(title);
  if (!confirmed) {
    return;
  }

  const result = (await store.deleteSession(targetSessionId)) as SessionResultLike;
  onApplyResult(result);
};

type ClearActiveChatParams = {
  activeChatSessionId: string | null;
  store: AnyRecord | null;
  getTimelineStateForPersistence: () => TimelineState | undefined;
  setChatSessionSummaries: (value: ChatSessionSummary[]) => void;
  restoreTimelineState: (timelineState?: TimelineState) => void;
  setMessages: (value: AnyRecord[]) => void;
  setFileEntryStates: (value: Record<string, "modified" | "accepted" | "rejected">) => void;
  clearAllDiffs: () => void;
};

export const clearActiveChatAction = async ({
  activeChatSessionId,
  store,
  getTimelineStateForPersistence,
  setChatSessionSummaries,
  restoreTimelineState,
  setMessages,
  setFileEntryStates,
  clearAllDiffs,
}: ClearActiveChatParams): Promise<void> => {
  if (activeChatSessionId && store) {
    restoreTimelineState(undefined);
    const result = await store.persistSession(activeChatSessionId, [], {
      timelineState: getTimelineStateForPersistence(),
    });
    setChatSessionSummaries(result.sessions);
  }

  setMessages([]);
  setFileEntryStates({});
  clearAllDiffs();
};
