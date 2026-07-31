import {
  MAX_VALIDATION_EVIDENCE_RECORDS,
  getValidationEvidenceStorageKey,
  installValidationEvidenceCollectors,
  listValidationEvidence,
  recordValidationEvidence,
} from "../src/library/validationEvidence";
import { Events } from "../src/library/eventBus";

const createStorage = (): Storage => {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
};

describe("validationEvidence", () => {
  it("isolates evidence by workspace", () => {
    const storage = createStorage();
    recordValidationEvidence(
      {
        kind: "workflow_event",
        source: "test",
        metadata: { state: "started" },
      },
      { storage, workspaceRoot: "/workspace/one", idFactory: () => "one" },
    );

    expect(listValidationEvidence({ storage, workspaceRoot: "/workspace/one" })).toHaveLength(1);
    expect(listValidationEvidence({ storage, workspaceRoot: "/workspace/two" })).toEqual([]);
    expect(storage.getItem(getValidationEvidenceStorageKey("/workspace/one"))).not.toBeNull();
  });

  it("retains only the newest bounded records", () => {
    const storage = createStorage();
    for (let index = 0; index <= MAX_VALIDATION_EVIDENCE_RECORDS; index += 1) {
      recordValidationEvidence(
        {
          kind: "provider_event",
          source: "test",
          metadata: { index },
        },
        {
          storage,
          workspaceRoot: "/workspace/one",
          idFactory: () => `event-${index}`,
          now: () => index,
        },
      );
    }

    const records = listValidationEvidence({ storage, workspaceRoot: "/workspace/one" });
    expect(records).toHaveLength(MAX_VALIDATION_EVIDENCE_RECORDS);
    expect(records[0].id).toBe("event-1");
    expect(records[records.length - 1].id).toBe(`event-${MAX_VALIDATION_EVIDENCE_RECORDS}`);
  });

  it("ignores tampered records missing required fields or mismatched workspace root", () => {
    const storage = createStorage();
    const workspaceRoot = "/workspace/one";

    const validRecord = {
      id: "valid-1",
      schemaVersion: 1,
      workspaceRoot,
      kind: "workflow_event",
      source: "test",
      occurredAt: 123,
      metadata: { ok: true },
    };

    const missingRequiredFields = {
      id: "invalid-1",
      schemaVersion: 1,
      workspaceRoot,
      kind: "workflow_event",
      occurredAt: 124,
    };

    const mismatchedWorkspaceRoot = {
      id: "invalid-2",
      schemaVersion: 1,
      workspaceRoot: "/workspace/other",
      kind: "workflow_event",
      source: "test",
      occurredAt: 125,
      metadata: { ok: false },
    };

    storage.setItem(
      getValidationEvidenceStorageKey(workspaceRoot),
      JSON.stringify([validRecord, missingRequiredFields, mismatchedWorkspaceRoot]),
    );

    const records = listValidationEvidence({ storage, workspaceRoot });
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe("valid-1");
  });

  it("collects lifecycle metadata without storing provider response content", () => {
    const listeners = new Map<string, (payload?: unknown) => void>();
    const bus = {
      subscribe: (event: string, listener: (payload?: unknown) => void) => {
        listeners.set(event, listener);
        return () => listeners.delete(event);
      },
    };
    const recorder = jest.fn(() => null);
    const cleanup = installValidationEvidenceCollectors({
      bus,
      recorder,
    });

    listeners.get(Events.CHAT_RESPONSE)?.({
      response: "private response content",
      tokensUsed: 42,
      timestamp: 100,
    });

    expect(recorder).toHaveBeenCalledWith({
      kind: "provider_event",
      source: "chat-provider",
      occurredAt: 100,
      metadata: { state: "completed", tokensUsed: 42 },
    });
    expect(JSON.stringify(recorder.mock.calls)).not.toContain("private response content");

    cleanup();
    expect(listeners.size).toBe(0);
  });
});
