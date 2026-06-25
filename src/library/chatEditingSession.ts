import {
  createChatEditingTimeline,
  type TimelineState,
} from "./chatEditingTimeline";
import type { PendingFileChange } from "./diff/closeDiffTabUndo";
import {
  mapTimelineDiffsToModifiedDocumentEntries,
  type ChatEditingModifiedDocumentEntry,
} from "./chatEditingModifiedDocumentEntry";

export type FileEntryLifecycleState = "modified" | "accepted" | "rejected";

export type ChatEditingComposerState = {
  changes: ChatEditingModifiedDocumentEntry[];
  fileEntryStates: Record<string, FileEntryLifecycleState>;
  areChangesAccepted: boolean;
};

export class ChatEditingSession {
  private timeline = createChatEditingTimeline();

  public getNextPendingChange<T extends PendingFileChange>(
    changes: T[],
    resolvedFilePath: string,
  ): T | null {
    if (!Array.isArray(changes) || changes.length === 0) {
      return null;
    }

    const currentIndex = changes.findIndex(
      (change) => change.filePath === resolvedFilePath,
    );

    if (currentIndex === -1) {
      return changes[0] || null;
    }

    const nextIndex = currentIndex + 1;
    if (nextIndex < changes.length) {
      return changes[nextIndex] || null;
    }

    return changes[0] || null;
  }

  public restoreTimelineState(timelineState?: TimelineState): void {
    const nextTimeline = createChatEditingTimeline();

    if (timelineState) {
      try {
        nextTimeline.restoreFromState(timelineState);
      } catch (error) {
        console.warn("Failed to restore chat editing timeline state", error);
      }
    }

    this.timeline = nextTimeline;
  }

  public getTimelineStateForPersistence(): TimelineState {
    return this.timeline.getStateForPersistence();
  }

  public recordToolEdits(requestId: string, changes: PendingFileChange[]): void {
    if (!requestId || !Array.isArray(changes) || changes.length === 0) {
      return;
    }

    const startStopId = `${requestId}::start`;
    const endStopId = `${requestId}::end`;

    this.timeline.createCheckpoint(requestId, startStopId, `Request ${requestId} started`);

    changes.forEach((change) => {
      const filePath = change.filePath;
      if (!filePath) {
        return;
      }

      const oldContent = typeof change.oldContent === "string" ? change.oldContent : "";
      const newContent = typeof change.newContent === "string" ? change.newContent : "";

      if (!this.timeline.hasFileBaseline(filePath, requestId)) {
        this.timeline.recordFileBaseline({
          filePath,
          requestId,
          content: oldContent,
          exists: change.fileExisted !== false,
        });
      }

      const type =
        change.fileExisted === false
          ? "create"
          : newContent.length === 0 && oldContent.length > 0
            ? "delete"
            : "edit";

      this.timeline.recordFileOperation({
        operationId: `${requestId}-${filePath}-${this.timeline.getCurrentEpoch()}`,
        epoch: this.timeline.getCurrentEpoch(),
        requestId,
        filePath,
        type,
        payload: {
          oldContent,
          newContent,
          content: newContent,
        },
      });
    });

    this.timeline.createCheckpoint(requestId, endStopId, `Request ${requestId} completed`);
  }

  public syncComposerStateFromTimeline(): ChatEditingComposerState {
    const diffs = this.timeline.getDiffsForFilesInSession();
    const changes = mapTimelineDiffsToModifiedDocumentEntries(diffs);
    const fileEntryStates: Record<string, FileEntryLifecycleState> = {};

    changes.forEach((change) => {
      fileEntryStates[change.filePath] = "modified";
    });

    return {
      changes,
      fileEntryStates,
      areChangesAccepted: changes.length === 0,
    };
  }

  public restoreFromSnapshot(requestId: string, stopId?: string): boolean {
    const checkpointId = this.timeline.getCheckpointIdForRequest(requestId, stopId);

    if (!checkpointId) {
      return false;
    }

    this.timeline.navigateToCheckpoint(checkpointId);
    return true;
  }

  public canUndo(): boolean {
    return this.timeline.canUndo();
  }

  public canRedo(): boolean {
    return this.timeline.canRedo();
  }

  public undoToLastCheckpoint(): void {
    this.timeline.undoToLastCheckpoint();
  }

  public redoToNextCheckpoint(): void {
    this.timeline.redoToNextCheckpoint();
  }

  public navigateToCheckpoint(checkpointId: string): void {
    this.timeline.navigateToCheckpoint(checkpointId);
  }

  public getCurrentEpoch(): number {
    return this.timeline.getCurrentEpoch();
  }
}

export const createChatEditingSession = (): ChatEditingSession =>
  new ChatEditingSession();
