import { createDiffSession } from "./diff/diffSession";

export type TimelineCheckpoint = {
  checkpointId: string;
  requestId?: string;
  undoStopId?: string;
  epoch: number;
  label: string;
  description?: string;
};

export type TimelineFileOperationType = "keep" | "undo" | "edit" | "create" | "delete";

export type TimelineFileOperation = {
  operationId: string;
  epoch: number;
  requestId?: string;
  filePath: string;
  type: TimelineFileOperationType;
  payload?: Record<string, unknown>;
};

export type TimelineFileState = {
  exists: boolean;
  content?: string;
};

export type TimelineEntryDiff = {
  filePath: string;
  originalContent: string;
  modifiedContent: string;
  added: number;
  removed: number;
  identical: boolean;
};

export type TimelineDiffStats = {
  added: number;
  removed: number;
};

export type TimelineFileBaseline = {
  filePath: string;
  requestId: string;
  content: string;
  exists: boolean;
  epoch: number;
};

export type TimelineState = {
  checkpoints: TimelineCheckpoint[];
  operations: TimelineFileOperation[];
  currentEpoch: number;
  epochCounter: number;
  baselines: Array<[string, TimelineFileBaseline]>;
};

const createId = (prefix: string): string =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const STOP_ID_EPOCH_PREFIX = "__epoch_";

const getBaselineKey = (filePath: string, requestId: string): string =>
  `${filePath}::${requestId}`;

export class ChatEditingTimeline {
  private epochCounter = 0;
  private checkpoints: TimelineCheckpoint[] = [];
  private operations: TimelineFileOperation[] = [];
  private currentEpoch = 0;
  private baselines = new Map<string, TimelineFileBaseline>();

  constructor() {
    this.seedInitialCheckpoint();
  }

  private seedInitialCheckpoint(): void {
    const epoch = this.incrementEpoch();
    this.checkpoints = [
      {
        checkpointId: "initial",
        epoch,
        label: "Initial State",
        description: "Starting point before any edits",
      },
    ];
    this.currentEpoch = epoch + 1;
  }

  private getVisibleOperationsAndCheckpoints(): {
    checkpoints: TimelineCheckpoint[];
    operations: TimelineFileOperation[];
  } {
    return {
      checkpoints: this.checkpoints
        .filter((checkpoint) => checkpoint.epoch < this.currentEpoch)
        .sort((a, b) => a.epoch - b.epoch),
      operations: this.operations
        .filter((operation) => operation.epoch < this.currentEpoch)
        .sort((a, b) => a.epoch - b.epoch),
    };
  }

  private getSortedCheckpoints(): TimelineCheckpoint[] {
    return [...this.checkpoints].sort((a, b) => a.epoch - b.epoch);
  }

  private getSortedOperations(): TimelineFileOperation[] {
    return [...this.operations].sort((a, b) => a.epoch - b.epoch);
  }

  private getAllBaselinesForFile(filePath: string): TimelineFileBaseline[] {
    return [...this.baselines.values()]
      .filter((baseline) => baseline.filePath === filePath)
      .sort((a, b) => a.epoch - b.epoch);
  }

  private findBestBaseline(filePath: string, epoch: number): TimelineFileBaseline | undefined {
    const candidates = this.getAllBaselinesForFile(filePath).filter(
      (baseline) => baseline.epoch <= epoch,
    );
    if (candidates.length === 0) {
      return undefined;
    }
    return candidates[candidates.length - 1];
  }

  private applyOperationToState(
    current: TimelineFileState,
    operation: TimelineFileOperation,
  ): TimelineFileState {
    const payload = operation.payload || {};
    const payloadContent =
      typeof payload.content === "string"
        ? payload.content
        : operation.type === "undo" && typeof payload.oldContent === "string"
          ? payload.oldContent
          : (operation.type === "keep" || operation.type === "edit" || operation.type === "create") &&
              typeof payload.newContent === "string"
            ? payload.newContent
            : undefined;

    if (operation.type === "delete") {
      return { exists: false, content: undefined };
    }

    if (operation.type === "create") {
      return {
        exists: true,
        content: payloadContent ?? "",
      };
    }

    if (payloadContent !== undefined) {
      return {
        exists: true,
        content: payloadContent,
      };
    }

    return current;
  }

  private reconstructFileStateAtEpoch(filePath: string, epoch: number): TimelineFileState {
    const baseline = this.findBestBaseline(filePath, epoch);
    if (!baseline) {
      return { exists: false, content: undefined };
    }

    let state: TimelineFileState = {
      exists: baseline.exists,
      content: baseline.content,
    };

    const operationsInRange = this.getSortedOperations().filter(
      (operation) =>
        operation.filePath === filePath &&
        operation.epoch >= baseline.epoch &&
        operation.epoch <= epoch,
    );

    for (const operation of operationsInRange) {
      state = this.applyOperationToState(state, operation);
    }

    return state;
  }

  private getRequestBounds(
    requestId: string,
  ): { start: TimelineCheckpoint; end?: TimelineCheckpoint } | undefined {
    const checkpoints = this.getSortedCheckpoints();
    const startIndex = checkpoints.findIndex((checkpoint) => checkpoint.requestId === requestId);
    if (startIndex === -1) {
      return undefined;
    }

    const start = checkpoints[startIndex];
    const end = checkpoints.find(
      (checkpoint, index) => index > startIndex && checkpoint.requestId !== requestId,
    );

    return { start, end };
  }

  private createEntryDiff(
    filePath: string,
    originalState: TimelineFileState,
    modifiedState: TimelineFileState,
  ): TimelineEntryDiff {
    const originalContent = originalState.exists ? originalState.content || "" : "";
    const modifiedContent = modifiedState.exists ? modifiedState.content || "" : "";

    const diffSession = createDiffSession(filePath, originalContent, modifiedContent);
    return {
      filePath,
      originalContent,
      modifiedContent,
      added: diffSession.linesAdded,
      removed: diffSession.linesRemoved,
      identical: originalContent === modifiedContent,
    };
  }

  public incrementEpoch(): number {
    return this.epochCounter++;
  }

  public createCheckpoint(
    requestId: string | undefined,
    undoStopId: string | undefined,
    label: string,
    description?: string,
  ): string {
    const existing = this.checkpoints.find(
      (checkpoint) =>
        checkpoint.requestId === requestId && checkpoint.undoStopId === undoStopId,
    );
    if (existing) {
      return existing.checkpointId;
    }

    const { checkpoints, operations } = this.getVisibleOperationsAndCheckpoints();
    const checkpointId = createId("checkpoint");
    const epoch = this.incrementEpoch();

    checkpoints.push({
      checkpointId,
      requestId,
      undoStopId,
      epoch,
      label,
      description,
    });

    this.checkpoints = checkpoints.sort((a, b) => a.epoch - b.epoch);
    this.operations = operations.sort((a, b) => a.epoch - b.epoch);
    this.currentEpoch = epoch + 1;

    return checkpointId;
  }

  public recordFileOperation(operation: TimelineFileOperation): void {
    if (operation.epoch < this.currentEpoch) {
      throw new Error(
        `Cannot record operation at epoch ${operation.epoch} when current epoch is ${this.currentEpoch}`,
      );
    }

    const { checkpoints, operations } = this.getVisibleOperationsAndCheckpoints();
    operations.push(operation);

    this.checkpoints = checkpoints.sort((a, b) => a.epoch - b.epoch);
    this.operations = operations.sort((a, b) => a.epoch - b.epoch);
    this.currentEpoch = operation.epoch + 1;
  }

  public recordFileBaseline(
    baseline: Omit<TimelineFileBaseline, "epoch"> & { epoch?: number },
  ): void {
    const resolvedEpoch =
      typeof baseline.epoch === "number"
        ? baseline.epoch
        : Math.max(0, this.currentEpoch - 1);

    const normalized: TimelineFileBaseline = {
      ...baseline,
      epoch: resolvedEpoch,
    };

    this.baselines.set(getBaselineKey(baseline.filePath, baseline.requestId), normalized);
  }

  public hasFileBaseline(filePath: string, requestId: string): boolean {
    return this.baselines.has(getBaselineKey(filePath, requestId));
  }

  public getCheckpointIdForRequest(
    requestId: string,
    undoStopId?: string,
  ): string | undefined {
    return this.checkpoints.find(
      (checkpoint) =>
        checkpoint.requestId === requestId &&
        (undoStopId === undefined || checkpoint.undoStopId === undoStopId),
    )?.checkpointId;
  }

  public getContentAtStop(
    requestId: string,
    filePath: string,
    stopId: string | undefined,
  ): string | undefined {
    let targetEpoch: number | undefined;

    if (stopId && stopId.startsWith(STOP_ID_EPOCH_PREFIX)) {
      targetEpoch = Number(stopId.slice(STOP_ID_EPOCH_PREFIX.length));
    } else {
      targetEpoch = this.getSortedCheckpoints().find(
        (checkpoint) =>
          checkpoint.requestId === requestId && checkpoint.undoStopId === stopId,
      )?.epoch;
    }

    if (typeof targetEpoch !== "number" || Number.isNaN(targetEpoch)) {
      return undefined;
    }

    const state = this.reconstructFileStateAtEpoch(filePath, targetEpoch);
    return state.exists ? state.content || "" : undefined;
  }

  public getEntryDiffBetweenStops(
    filePath: string,
    requestId: string | undefined,
    stopId: string | undefined,
  ): TimelineEntryDiff | undefined {
    const checkpoints = this.getSortedCheckpoints();
    const startIndex = checkpoints.findIndex(
      (checkpoint) =>
        checkpoint.requestId === requestId && checkpoint.undoStopId === stopId,
    );
    if (startIndex === -1) {
      return undefined;
    }

    const start = checkpoints[startIndex];
    const end = checkpoints[startIndex + 1];
    if (!end) {
      return undefined;
    }

    const originalState = this.reconstructFileStateAtEpoch(filePath, start.epoch);
    const modifiedState = this.reconstructFileStateAtEpoch(filePath, end.epoch);
    return this.createEntryDiff(filePath, originalState, modifiedState);
  }

  public getEntryDiffBetweenRequests(
    filePath: string,
    startRequestId: string,
    stopRequestId: string,
  ): TimelineEntryDiff | undefined {
    const startBounds = this.getRequestBounds(startRequestId);
    const stopBounds = this.getRequestBounds(stopRequestId);
    if (!startBounds || !stopBounds) {
      return undefined;
    }

    const originalState = this.reconstructFileStateAtEpoch(filePath, startBounds.start.epoch);
    const modifiedState = this.reconstructFileStateAtEpoch(filePath, stopBounds.start.epoch);
    return this.createEntryDiff(filePath, originalState, modifiedState);
  }

  public getDiffsForFilesInRequest(requestId: string): TimelineEntryDiff[] {
    const bounds = this.getRequestBounds(requestId);
    if (!bounds) {
      return [];
    }

    const startEpoch = bounds.start.epoch;
    const endEpoch = bounds.end ? bounds.end.epoch : Math.max(0, this.currentEpoch - 1);

    const filePaths = new Set<string>();
    this.getSortedOperations().forEach((operation) => {
      if (
        operation.epoch >= startEpoch &&
        operation.epoch <= endEpoch &&
        operation.requestId === requestId
      ) {
        filePaths.add(operation.filePath);
      }
    });
    [...this.baselines.values()].forEach((baseline) => {
      if (baseline.requestId === requestId) {
        filePaths.add(baseline.filePath);
      }
    });

    return [...filePaths]
      .sort((a, b) => a.localeCompare(b))
      .map((filePath) => {
        const originalState = this.reconstructFileStateAtEpoch(filePath, startEpoch);
        const modifiedState = this.reconstructFileStateAtEpoch(filePath, endEpoch);
        return this.createEntryDiff(filePath, originalState, modifiedState);
      });
  }

  public getDiffsForFilesInSession(): TimelineEntryDiff[] {
    const filePaths = new Set<string>();
    this.operations.forEach((operation) => filePaths.add(operation.filePath));
    this.baselines.forEach((baseline) => filePaths.add(baseline.filePath));

    const sessionStartEpoch = this.getSortedCheckpoints()[0]?.epoch ?? 0;
    const sessionEndEpoch = Math.max(0, this.currentEpoch - 1);

    return [...filePaths]
      .sort((a, b) => a.localeCompare(b))
      .map((filePath) => {
        const originalState = this.reconstructFileStateAtEpoch(filePath, sessionStartEpoch);
        const modifiedState = this.reconstructFileStateAtEpoch(filePath, sessionEndEpoch);
        return this.createEntryDiff(filePath, originalState, modifiedState);
      });
  }

  public getDiffForSession(): TimelineDiffStats {
    return this.getDiffsForFilesInSession().reduce<TimelineDiffStats>(
      (acc, diff) => ({
        added: acc.added + diff.added,
        removed: acc.removed + diff.removed,
      }),
      { added: 0, removed: 0 },
    );
  }

  public hasEditsInRequest(requestId: string): boolean {
    return this.operations.some((operation) => operation.requestId === requestId);
  }

  private getUndoTargetCheckpoint(): TimelineCheckpoint | undefined {
    const sorted = [...this.checkpoints].sort((a, b) => a.epoch - b.epoch);
    let currentIdx = -1;
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      if (sorted[i].epoch < this.currentEpoch) {
        currentIdx = i;
        break;
      }
    }
    if (currentIdx <= 0) {
      return undefined;
    }
    return sorted[currentIdx - 1];
  }

  private getRedoTargetCheckpoint(): TimelineCheckpoint | undefined {
    const sorted = [...this.checkpoints].sort((a, b) => a.epoch - b.epoch);
    return sorted.find((checkpoint) => checkpoint.epoch >= this.currentEpoch);
  }

  public canUndo(): boolean {
    return Boolean(this.getUndoTargetCheckpoint());
  }

  public canRedo(): boolean {
    return Boolean(this.getRedoTargetCheckpoint());
  }

  public navigateToCheckpoint(checkpointId: string): void {
    const target = this.checkpoints.find(
      (checkpoint) => checkpoint.checkpointId === checkpointId,
    );
    if (!target) {
      throw new Error(`Checkpoint ${checkpointId} not found`);
    }

    this.currentEpoch = target.epoch + 1;
  }

  public undoToLastCheckpoint(): void {
    const target = this.getUndoTargetCheckpoint();
    if (!target) {
      return;
    }

    this.currentEpoch = target.epoch + 1;
  }

  public redoToNextCheckpoint(): void {
    const target = this.getRedoTargetCheckpoint();
    if (!target) {
      return;
    }

    this.currentEpoch = target.epoch + 1;
  }

  public getStateForPersistence(): TimelineState {
    return {
      checkpoints: [...this.checkpoints],
      operations: [...this.operations],
      currentEpoch: this.currentEpoch,
      epochCounter: this.epochCounter,
      baselines: [...this.baselines.entries()],
    };
  }

  public restoreFromState(state: TimelineState): void {
    this.checkpoints = [...state.checkpoints].sort((a, b) => a.epoch - b.epoch);
    this.operations = [...state.operations].sort((a, b) => a.epoch - b.epoch);
    this.currentEpoch = state.currentEpoch;
    this.epochCounter = state.epochCounter;
    this.baselines = new Map(state.baselines);
  }

  public getCurrentEpoch(): number {
    return this.currentEpoch;
  }

  public getCheckpoints(): readonly TimelineCheckpoint[] {
    return [...this.checkpoints].sort((a, b) => a.epoch - b.epoch);
  }

  public getOperations(): readonly TimelineFileOperation[] {
    return [...this.operations].sort((a, b) => a.epoch - b.epoch);
  }
}

export const createChatEditingTimeline = (): ChatEditingTimeline =>
  new ChatEditingTimeline();
