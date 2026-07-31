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
