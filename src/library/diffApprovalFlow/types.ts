export type ReviewDecision = 'pending' | 'approved' | 'rejected';
export type AggregateDecision = ReviewDecision | 'partial';
export type ReviewStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'partially-approved'
  | 'no-changes';

export type ApprovalMode = 'hunk' | 'file';
export type LineType = 'context' | 'add' | 'delete' | 'meta';

export type GitScope =
  | { type: 'repository' }
  | { type: 'files'; files: string[] };

export type ReviewSource =
  | {
      type: 'commit';
      candidateRef: string;
      candidateSha: string;
    }
  | {
      type: 'working-tree';
      /** Hash of the canonical diff at review creation time. */
      snapshotHash: string;
    }
  | {
      type: 'content';
      /** Hash of the original (baseline) content at review creation time. */
      originalHash: string;
      /** Hash of the modified (candidate) content at review creation time. */
      modifiedHash: string;
    };

export interface ReviewLine {
  type: LineType;
  oldLine: number | null;
  newLine: number | null;
  content: string;
}

export interface ReviewHunk {
  id: string;
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  additions: number;
  deletions: number;
  decision: ReviewDecision;
  lines: ReviewLine[];
}

export interface ReviewFile {
  id: string;
  oldPath: string | null;
  newPath: string | null;
  additions: number;
  deletions: number;
  binary: boolean;
  approvalMode: ApprovalMode;
  decision: AggregateDecision;
  reason?: string;
  hunks: ReviewHunk[];
}

export interface GitReview {
  id: string;
  baseRef: string;
  baseSha: string;
  source: ReviewSource;
  scope: GitScope;
  createdAt: string;
  status: ReviewStatus;
  files: ReviewFile[];
}

export interface FinalizeOptions {
  branchName?: string;
  commitMessage?: string;
}

export interface FinalizeResult {
  reviewId: string;
  status: ReviewStatus;
  branch: string | null;
  commit: string | null;
  approvedFiles: number;
  approvedHunks: number;
  patch: string;
}
