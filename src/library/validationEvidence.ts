import { getWorkspaceRoot } from "./workspaceIdentity";
import { eventBus, Events } from "./eventBus";

export const VALIDATION_EVIDENCE_SCHEMA_VERSION = 1;
export const MAX_VALIDATION_EVIDENCE_RECORDS = 1000;
const VALIDATION_EVIDENCE_KEY_PREFIX = "iris.validation_evidence.v1";

export type ValidationEvidenceKind =
  | "action_decision"
  | "file_link_opened"
  | "provider_event"
  | "workflow_event"
  | "workflow_outcome";

export type ValidationEvidenceRecord = {
  id: string;
  schemaVersion: number;
  workspaceRoot: string;
  kind: ValidationEvidenceKind;
  source: string;
  occurredAt: number;
  workflowId?: string;
  entityType?: string;
  entityId?: string;
  metadata: Record<string, unknown>;
};

type ValidationEvidenceInput = Omit<
  ValidationEvidenceRecord,
  "id" | "schemaVersion" | "workspaceRoot" | "occurredAt"
> & {
  occurredAt?: number;
};

type ValidationEvidenceStoreOptions = {
  storage?: Storage | null;
  workspaceRoot?: string;
  now?: () => number;
  idFactory?: () => string;
};

const getStorage = (storage?: Storage | null): Storage | null => {
  if (storage !== undefined) return storage;
  return typeof window !== "undefined" ? window.localStorage : null;
};

const normalizeWorkspaceRoot = (workspaceRoot?: string): string =>
  (workspaceRoot || getWorkspaceRoot() || "global").trim() || "global";

export const getValidationEvidenceStorageKey = (workspaceRoot: string): string =>
  `${VALIDATION_EVIDENCE_KEY_PREFIX}:${encodeURIComponent(workspaceRoot)}`;

const VALIDATION_EVIDENCE_KINDS: Set<ValidationEvidenceKind> = new Set([
  "action_decision",
  "file_link_opened",
  "provider_event",
  "workflow_event",
  "workflow_outcome",
]);

const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isValidationEvidenceRecordForWorkspace = (
  value: unknown,
  workspaceRoot: string,
): value is ValidationEvidenceRecord => {
  if (!isObjectRecord(value)) {
    return false;
  }

  const workflowId = value.workflowId;
  const entityType = value.entityType;
  const entityId = value.entityId;

  return (
    value.schemaVersion === VALIDATION_EVIDENCE_SCHEMA_VERSION &&
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    typeof value.workspaceRoot === "string" &&
    value.workspaceRoot === workspaceRoot &&
    typeof value.kind === "string" &&
    VALIDATION_EVIDENCE_KINDS.has(value.kind as ValidationEvidenceKind) &&
    typeof value.source === "string" &&
    value.source.trim().length > 0 &&
    typeof value.occurredAt === "number" &&
    Number.isFinite(value.occurredAt) &&
    isObjectRecord(value.metadata) &&
    (workflowId === undefined || typeof workflowId === "string") &&
    (entityType === undefined || typeof entityType === "string") &&
    (entityId === undefined || typeof entityId === "string")
  );
};

const readRecords = (
  storage: Storage | null,
  workspaceRoot: string,
): ValidationEvidenceRecord[] => {
  if (!storage) return [];

  try {
    const raw = storage.getItem(getValidationEvidenceStorageKey(workspaceRoot));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      (record): record is ValidationEvidenceRecord =>
        isValidationEvidenceRecordForWorkspace(record, workspaceRoot),
    );
  } catch {
    return [];
  }
};

const createEvidenceId = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `evidence-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

export const recordValidationEvidence = (
  input: ValidationEvidenceInput,
  options: ValidationEvidenceStoreOptions = {},
): ValidationEvidenceRecord | null => {
  const storage = getStorage(options.storage);
  if (!storage) return null;

  const workspaceRoot = normalizeWorkspaceRoot(options.workspaceRoot);
  const record: ValidationEvidenceRecord = {
    ...input,
    id: (options.idFactory || createEvidenceId)(),
    schemaVersion: VALIDATION_EVIDENCE_SCHEMA_VERSION,
    workspaceRoot,
    occurredAt: input.occurredAt ?? (options.now || Date.now)(),
    metadata: input.metadata || {},
  };

  const records = readRecords(storage, workspaceRoot);
  records.push(record);
  const retained = records.slice(-MAX_VALIDATION_EVIDENCE_RECORDS);

  try {
    storage.setItem(
      getValidationEvidenceStorageKey(workspaceRoot),
      JSON.stringify(retained),
    );
    return record;
  } catch {
    return null;
  }
};

export const listValidationEvidence = (
  options: ValidationEvidenceStoreOptions = {},
): ValidationEvidenceRecord[] => {
  const workspaceRoot = normalizeWorkspaceRoot(options.workspaceRoot);
  return readRecords(getStorage(options.storage), workspaceRoot);
};

export const clearValidationEvidence = (
  options: ValidationEvidenceStoreOptions = {},
): void => {
  const storage = getStorage(options.storage);
  if (!storage) return;
  const workspaceRoot = normalizeWorkspaceRoot(options.workspaceRoot);
  storage.removeItem(getValidationEvidenceStorageKey(workspaceRoot));
};

type EvidenceEventBus = {
  subscribe: (event: string, listener: (payload?: unknown) => void) => () => void;
};

type EvidenceRecorder = typeof recordValidationEvidence;

let defaultCollectorsCleanup: (() => void) | null = null;

const asPayload = (payload: unknown): Record<string, unknown> =>
  payload && typeof payload === "object"
    ? payload as Record<string, unknown>
    : {};

const safeString = (value: unknown, maxLength = 500): string | undefined =>
  typeof value === "string" && value.trim()
    ? value.trim().slice(0, maxLength)
    : undefined;

const safeNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

export const installValidationEvidenceCollectors = ({
  bus = eventBus,
  recorder = recordValidationEvidence,
}: {
  bus?: EvidenceEventBus;
  recorder?: EvidenceRecorder;
} = {}): (() => void) => {
  if (bus === eventBus && defaultCollectorsCleanup) {
    return defaultCollectorsCleanup;
  }

  const subscriptions = [
    bus.subscribe(Events.AGENT_START, (rawPayload) => {
      const payload = asPayload(rawPayload);
      recorder({
        kind: "workflow_event",
        source: "agent",
        occurredAt: safeNumber(payload.timestamp),
        metadata: {
          state: "started",
          task: safeString(payload.task),
          type: safeString(payload.type),
        },
      });
    }),
    bus.subscribe(Events.AGENT_COMPLETE, (rawPayload) => {
      const payload = asPayload(rawPayload);
      recorder({
        kind: "workflow_outcome",
        source: "agent",
        occurredAt: safeNumber(payload.timestamp),
        metadata: {
          state: "completed",
          task: safeString(payload.task),
          duration: safeNumber(payload.duration),
        },
      });
    }),
    bus.subscribe(Events.AGENT_ERROR, (rawPayload) => {
      const payload = asPayload(rawPayload);
      recorder({
        kind: "workflow_outcome",
        source: "agent",
        occurredAt: safeNumber(payload.timestamp),
        metadata: {
          state: "failed",
          task: safeString(payload.task),
          error: safeString(payload.error),
        },
      });
    }),
    bus.subscribe(Events.CHAT_RESPONSE, (rawPayload) => {
      const payload = asPayload(rawPayload);
      recorder({
        kind: "provider_event",
        source: "chat-provider",
        occurredAt: safeNumber(payload.timestamp),
        metadata: {
          state: "completed",
          tokensUsed: safeNumber(payload.tokensUsed),
        },
      });
    }),
    bus.subscribe(Events.CHAT_ERROR, (rawPayload) => {
      const payload = asPayload(rawPayload);
      recorder({
        kind: "provider_event",
        source: "chat-provider",
        occurredAt: safeNumber(payload.timestamp),
        metadata: {
          state: "failed",
          error: safeString(payload.error),
        },
      });
    }),
  ];

  const cleanup = () => {
    subscriptions.forEach((unsubscribe) => unsubscribe());
    if (bus === eventBus) {
      defaultCollectorsCleanup = null;
    }
  };

  if (bus === eventBus) {
    defaultCollectorsCleanup = cleanup;
  }

  return cleanup;
};
