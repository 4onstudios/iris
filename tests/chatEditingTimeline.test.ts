import {
  ChatEditingTimeline,
  createChatEditingTimeline,
  type TimelineState,
} from "../src/library/chatEditingTimeline";

describe("chatEditingTimeline", () => {
  let timeline: ChatEditingTimeline;

  beforeEach(() => {
    timeline = createChatEditingTimeline();
  });

  it("seeds initial checkpoint", () => {
    const checkpoints = timeline.getCheckpoints();
    expect(checkpoints).toHaveLength(1);
    expect(checkpoints[0].checkpointId).toBe("initial");
    expect(checkpoints[0].label).toBe("Initial State");
    expect(timeline.getCurrentEpoch()).toBeGreaterThan(0);
  });

  it("creates idempotent checkpoint per request/undoStop pair", () => {
    const first = timeline.createCheckpoint("req-1", "stop-1", "Edit 1");
    const second = timeline.createCheckpoint("req-1", "stop-1", "Edit 1 duplicate");

    expect(first).toBe(second);
    const matches = timeline
      .getCheckpoints()
      .filter((checkpoint) => checkpoint.requestId === "req-1" && checkpoint.undoStopId === "stop-1");
    expect(matches).toHaveLength(1);
  });

  it("records file operations in epoch order", () => {
    const operationA = {
      operationId: "op-a",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "keep" as const,
      payload: { ok: true },
    };

    timeline.recordFileOperation(operationA);

    const operationB = {
      operationId: "op-b",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/b.ts",
      type: "undo" as const,
    };

    timeline.recordFileOperation(operationB);

    expect(timeline.getOperations().map((operation) => operation.operationId)).toEqual([
      "op-a",
      "op-b",
    ]);
    expect(timeline.getCurrentEpoch()).toBe(operationB.epoch + 1);
  });

  it("throws when recording operation behind current epoch", () => {
    const epoch = timeline.getCurrentEpoch();

    timeline.recordFileOperation({
      operationId: "op-a",
      epoch,
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "keep",
    });

    expect(() =>
      timeline.recordFileOperation({
        operationId: "op-b",
        epoch,
        requestId: "req-1",
        filePath: "src/b.ts",
        type: "undo",
      }),
    ).toThrow(/Cannot record operation at epoch/);
  });

  it("records and resolves baselines by request", () => {
    timeline.recordFileBaseline({
      filePath: "src/a.ts",
      requestId: "req-1",
      content: "old",
      exists: true,
    });

    expect(timeline.hasFileBaseline("src/a.ts", "req-1")).toBe(true);
    expect(timeline.hasFileBaseline("src/a.ts", "req-2")).toBe(false);
  });

  it("navigates directly to checkpoint", () => {
    const baselineEpoch = timeline.getCurrentEpoch();
    const checkpointId = timeline.createCheckpoint("req-1", "stop-1", "Step 1");

    // Move forward with one operation.
    timeline.recordFileOperation({
      operationId: "op-a",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "keep",
    });

    expect(timeline.getCurrentEpoch()).toBeGreaterThan(baselineEpoch + 1);

    timeline.navigateToCheckpoint(checkpointId);
    const targetEpoch =
      timeline
        .getCheckpoints()
        .find((checkpoint) => checkpoint.checkpointId === checkpointId)?.epoch ?? 0;
    expect(timeline.getCurrentEpoch()).toBe(targetEpoch + 1);
  });

  it("supports undo and redo across checkpoints", () => {
    const cp1 = timeline.createCheckpoint("req-1", "stop-1", "Step 1");
    timeline.recordFileOperation({
      operationId: "op-a",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "keep",
    });

    const cp2 = timeline.createCheckpoint("req-1", "stop-2", "Step 2");
    timeline.recordFileOperation({
      operationId: "op-b",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/b.ts",
      type: "undo",
    });

    const beforeUndo = timeline.getCurrentEpoch();
    expect(timeline.canUndo()).toBe(true);
    timeline.undoToLastCheckpoint();
    expect(timeline.getCurrentEpoch()).toBeLessThan(beforeUndo);

    expect(timeline.canRedo()).toBe(true);
    timeline.redoToNextCheckpoint();
    const cp2Epoch =
      timeline
        .getCheckpoints()
        .find((checkpoint) => checkpoint.checkpointId === cp2)?.epoch ?? 0;
    expect(timeline.getCurrentEpoch()).toBe(cp2Epoch + 1);

    // deterministic sanity check that we can still navigate to cp1
    timeline.navigateToCheckpoint(cp1);
    const cp1Epoch =
      timeline
        .getCheckpoints()
        .find((checkpoint) => checkpoint.checkpointId === cp1)?.epoch ?? 0;
    expect(timeline.getCurrentEpoch()).toBe(cp1Epoch + 1);
  });

  it("persists and restores state", () => {
    const checkpointId = timeline.createCheckpoint("req-1", "stop-1", "Step 1");
    timeline.recordFileBaseline({
      filePath: "src/a.ts",
      requestId: "req-1",
      content: "before",
      exists: true,
    });
    timeline.recordFileOperation({
      operationId: "op-a",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "edit",
    });

    const state = timeline.getStateForPersistence();

    const restored = createChatEditingTimeline();
    restored.restoreFromState(state as TimelineState);

    expect(restored.getCheckpoints()).toEqual(timeline.getCheckpoints());
    expect(restored.getOperations()).toEqual(timeline.getOperations());
    expect(restored.getCurrentEpoch()).toBe(timeline.getCurrentEpoch());
    expect(restored.getCheckpointIdForRequest("req-1", "stop-1")).toBe(checkpointId);
    expect(restored.hasFileBaseline("src/a.ts", "req-1")).toBe(true);
  });

  it("reconstructs content at stop", () => {
    timeline.recordFileBaseline({
      filePath: "src/a.ts",
      requestId: "req-1",
      content: "before\n",
      exists: true,
    });

    const opEpoch = timeline.getCurrentEpoch();
    timeline.recordFileOperation({
      operationId: "op-a",
      epoch: opEpoch,
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "edit",
      payload: { newContent: "after\n" },
    });

    const stopId = "stop-1";
    timeline.createCheckpoint("req-1", stopId, "Edit complete");

    expect(timeline.getContentAtStop("req-1", "src/a.ts", stopId)).toBe("after\n");
  });

  it("computes diff between stops", () => {
    timeline.recordFileBaseline({
      filePath: "src/a.ts",
      requestId: "req-1",
      content: "a\n",
      exists: true,
    });

    const stop1 = "stop-1";
    timeline.createCheckpoint("req-1", stop1, "Before change");

    timeline.recordFileOperation({
      operationId: "op-a",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "edit",
      payload: { newContent: "a\nb\n" },
    });

    timeline.createCheckpoint("req-1", "stop-2", "After change");

    const diff = timeline.getEntryDiffBetweenStops("src/a.ts", "req-1", stop1);
    expect(diff).toBeDefined();
    expect(diff?.added).toBeGreaterThan(0);
    expect(diff?.identical).toBe(false);
  });

  it("computes diffs for files in request", () => {
    timeline.recordFileBaseline({
      filePath: "src/a.ts",
      requestId: "req-1",
      content: "old\n",
      exists: true,
    });
    timeline.recordFileBaseline({
      filePath: "src/b.ts",
      requestId: "req-1",
      content: "one\n",
      exists: true,
    });

    timeline.createCheckpoint("req-1", "start", "Start request");

    timeline.recordFileOperation({
      operationId: "op-a",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "edit",
      payload: { newContent: "new\n" },
    });
    timeline.recordFileOperation({
      operationId: "op-b",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/b.ts",
      type: "edit",
      payload: { newContent: "one\ntwo\n" },
    });

    timeline.createCheckpoint("req-1", "end", "End request");
    timeline.createCheckpoint("req-2", "start", "Next request");

    const diffs = timeline.getDiffsForFilesInRequest("req-1");
    expect(diffs.map((diff) => diff.filePath)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(diffs.some((diff) => !diff.identical)).toBe(true);
  });

  it("computes session aggregate diff stats", () => {
    timeline.recordFileBaseline({
      filePath: "src/a.ts",
      requestId: "req-1",
      content: "x\n",
      exists: true,
    });
    timeline.createCheckpoint("req-1", "start", "Start request");
    timeline.recordFileOperation({
      operationId: "op-a",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "edit",
      payload: { newContent: "x\ny\n" },
    });

    const stats = timeline.getDiffForSession();
    expect(stats.added).toBeGreaterThanOrEqual(1);
    expect(stats.removed).toBeGreaterThanOrEqual(0);
  });

  it("checks whether a request has edits", () => {
    expect(timeline.hasEditsInRequest("req-1")).toBe(false);

    timeline.recordFileOperation({
      operationId: "op-a",
      epoch: timeline.getCurrentEpoch(),
      requestId: "req-1",
      filePath: "src/a.ts",
      type: "edit",
      payload: { newContent: "updated\n" },
    });

    expect(timeline.hasEditsInRequest("req-1")).toBe(true);
    expect(timeline.hasEditsInRequest("req-2")).toBe(false);
  });
});
