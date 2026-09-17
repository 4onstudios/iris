import type {
  AggregateDecision,
  GitReview,
  ReviewDecision,
  ReviewFile,
  ReviewStatus,
} from "./types";

/**
 * Pure decision-tracking engine shared by every approval flow.
 *
 * These functions only mutate the plain `GitReview` data structure — they
 * have no knowledge of Git, the file system, or in-memory content diffing.
 * `GitApprovalFlow` wraps them with repository-scope assertions;
 * `ContentApprovalFlow` calls them directly.
 */

export function setHunkDecision(
  review: GitReview,
  hunkId: string,
  decision: ReviewDecision,
): GitReview {
  for (const file of review.files) {
    const hunk = file.hunks.find((item) => item.id === hunkId);
    if (!hunk) continue;
    if (file.approvalMode !== "hunk") {
      throw new Error(
        `File "${file.newPath ?? file.oldPath}" requires whole-file approval.`,
      );
    }
    hunk.decision = decision;
    refreshReview(review);
    return review;
  }
  throw new Error(`Unknown hunk: ${hunkId}`);
}

export function setFileDecision(
  review: GitReview,
  fileId: string,
  decision: ReviewDecision,
): GitReview {
  const file = review.files.find((item) => item.id === fileId);
  if (!file) throw new Error(`Unknown file: ${fileId}`);
  setFileDecisionInternal(file, decision);
  refreshReview(review);
  return review;
}

export function setFileDecisionInternal(
  file: ReviewFile,
  decision: ReviewDecision,
): void {
  file.decision = decision;
  if (file.approvalMode === "hunk") {
    for (const hunk of file.hunks) hunk.decision = decision;
  }
}

export function refreshReview(review: GitReview): ReviewStatus {
  if (review.files.length === 0) return (review.status = "no-changes");
  for (const file of review.files) refreshFile(file);

  const decisions = review.files.map((file) => file.decision);
  if (decisions.some((decision) => decision === "pending")) {
    return (review.status = "pending");
  }
  if (decisions.every((decision) => decision === "approved")) {
    return (review.status = "approved");
  }
  if (decisions.every((decision) => decision === "rejected")) {
    return (review.status = "rejected");
  }
  return (review.status = "partially-approved");
}

export function refreshFile(file: ReviewFile): void {
  if (file.approvalMode === "file") return;
  if (file.hunks.length === 0) return void (file.decision = "pending");

  const decisions = file.hunks.map((hunk) => hunk.decision);
  let aggregate: AggregateDecision;
  if (decisions.some((decision) => decision === "pending"))
    aggregate = "pending";
  else if (decisions.every((decision) => decision === "approved"))
    aggregate = "approved";
  else if (decisions.every((decision) => decision === "rejected"))
    aggregate = "rejected";
  else aggregate = "partial";
  file.decision = aggregate;
}

export function getApprovalStats(review: GitReview): {
  approvedFiles: number;
  approvedHunks: number;
} {
  let approvedFiles = 0;
  let approvedHunks = 0;
  for (const file of review.files) {
    if (file.decision === "approved" || file.decision === "partial")
      approvedFiles++;
    approvedHunks += file.hunks.filter(
      (hunk) => hunk.decision === "approved",
    ).length;
  }
  return { approvedFiles, approvedHunks };
}

export function approveAllFiles(review: GitReview): GitReview {
  for (const file of review.files) setFileDecisionInternal(file, "approved");
  refreshReview(review);
  return review;
}

export function rejectAllFiles(review: GitReview): GitReview {
  for (const file of review.files) setFileDecisionInternal(file, "rejected");
  refreshReview(review);
  return review;
}
