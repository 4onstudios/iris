import type { ChatSessionSummary } from "../../library/chatSessionStore";

export type SessionRecencyBucket =
  | "today"
  | "yesterday"
  | "last7"
  | "last30"
  | "older";

export type GroupedSessionSummary = {
  key: SessionRecencyBucket;
  label: string;
  sessions: ChatSessionSummary[];
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const toUtcNormalizedDayIndex = (value: Date): number =>
  Math.floor(
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()) / MS_PER_DAY,
  );

export const getSessionRecencyBucket = (
  updatedAt: number,
  nowTimestamp: number = Date.now(),
): SessionRecencyBucket => {
  const sessionDate = new Date(updatedAt);
  const nowDate = new Date(nowTimestamp);

  const dayDiff =
    toUtcNormalizedDayIndex(nowDate) - toUtcNormalizedDayIndex(sessionDate);

  if (dayDiff <= 0) {
    return "today";
  }
  if (dayDiff === 1) {
    return "yesterday";
  }
  if (dayDiff <= 7) {
    return "last7";
  }
  if (dayDiff <= 30) {
    return "last30";
  }
  return "older";
};

export const groupSessionsByRecency = (
  sessions: ChatSessionSummary[],
): GroupedSessionSummary[] => {
  const labels: Record<SessionRecencyBucket, string> = {
    today: "Today",
    yesterday: "Yesterday",
    last7: "Last 7 Days",
    last30: "Last 30 Days",
    older: "Older",
  };

  const order: SessionRecencyBucket[] = [
    "today",
    "yesterday",
    "last7",
    "last30",
    "older",
  ];

  const grouped = new Map<SessionRecencyBucket, ChatSessionSummary[]>();
  for (const session of sessions) {
    const bucket = getSessionRecencyBucket(session.updatedAt);
    const existing = grouped.get(bucket) || [];
    existing.push(session);
    grouped.set(bucket, existing);
  }

  return order
    .map((key) => ({
      key,
      label: labels[key],
      sessions: grouped.get(key) || [],
    }))
    .filter((group) => group.sessions.length > 0);
};
