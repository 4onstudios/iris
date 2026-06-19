export type EditLifecycleState =
  | "no-pending-edits"
  | "pending-acceptance"
  | "accepted"
  | "discarded";

export type EditHandledState = "pending" | "handled";

export type EditResolutionState =
  | "none"
  | "accepted"
  | "discarded"
  | "mixed"
  | "unknown";

export type EditLifecycleModel = {
  pendingCount: number;
  handled: EditHandledState;
  resolution: EditResolutionState;
  summary: EditLifecycleState;
};

export type EditLifecycleTransition =
  | { type: "reset" }
  | { type: "pending-edits"; pendingCount?: number }
  | { type: "accepted" }
  | { type: "discarded" };

export const createEditLifecycleModel = (): EditLifecycleModel => ({
  pendingCount: 0,
  handled: "handled",
  resolution: "none",
  summary: "no-pending-edits",
});

export const deriveEditLifecycleState = ({
  hasPendingEdits,
  hasAcceptedAction,
  hasDiscardedAction,
}: {
  hasPendingEdits: boolean;
  hasAcceptedAction: boolean;
  hasDiscardedAction: boolean;
}): EditLifecycleState => {
  if (hasPendingEdits) {
    return "pending-acceptance";
  }

  if (hasAcceptedAction) {
    return "accepted";
  }

  if (hasDiscardedAction) {
    return "discarded";
  }

  return "no-pending-edits";
};

export const deriveEditLifecycleModel = ({
  hasPendingEdits,
  hasAcceptedAction,
  hasDiscardedAction,
  pendingCount,
}: {
  hasPendingEdits: boolean;
  hasAcceptedAction: boolean;
  hasDiscardedAction: boolean;
  pendingCount?: number;
}): EditLifecycleModel => {
  const summary = deriveEditLifecycleState({
    hasPendingEdits,
    hasAcceptedAction,
    hasDiscardedAction,
  });

  if (summary === "pending-acceptance") {
    return {
      pendingCount: Math.max(1, pendingCount ?? 1),
      handled: "pending",
      resolution: "unknown",
      summary,
    };
  }

  if (summary === "accepted") {
    return {
      pendingCount: 0,
      handled: "handled",
      resolution: "accepted",
      summary,
    };
  }

  if (summary === "discarded") {
    return {
      pendingCount: 0,
      handled: "handled",
      resolution: "discarded",
      summary,
    };
  }

  return createEditLifecycleModel();
};

export const applyEditLifecycleTransition = (
  current: EditLifecycleModel,
  transition: EditLifecycleTransition,
): EditLifecycleModel => {
  switch (transition.type) {
    case "reset":
      return createEditLifecycleModel();
    case "pending-edits": {
      const nextPendingCount = Math.max(1, transition.pendingCount ?? 1);
      return {
        pendingCount: nextPendingCount,
        handled: "pending",
        resolution: current.resolution === "accepted" || current.resolution === "discarded"
          ? "mixed"
          : "unknown",
        summary: "pending-acceptance",
      };
    }
    case "accepted":
      return {
        pendingCount: 0,
        handled: "handled",
        resolution: current.resolution === "discarded" ? "mixed" : "accepted",
        summary: "accepted",
      };
    case "discarded":
      return {
        pendingCount: 0,
        handled: "handled",
        resolution: current.resolution === "accepted" ? "mixed" : "discarded",
        summary: "discarded",
      };
    default:
      return current;
  }
};
