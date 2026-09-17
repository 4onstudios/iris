import { GitApprovalFlow } from "./git-approval-flow";
import type { GitReview } from "./types";

/** Minimal shape most IDE/editor integrations can provide. */
export interface ActiveEditorFile {
  filePath: string;
  /** Optional hint from the IDE. The core flow reads saved disk state only. */
  isDirty?: boolean;
}

/**
 * Thin IDE-facing adapter. It intentionally contains no VS Code/JetBrains
 * dependency, so the core package can be embedded anywhere.
 */
export class GitApprovalEditorAdapter {
  private constructor(
    public readonly flow: GitApprovalFlow,
    public readonly file: ActiveEditorFile,
  ) {}

  static async open(file: ActiveEditorFile): Promise<GitApprovalEditorAdapter> {
    const flow = await GitApprovalFlow.fromFile(file.filePath);
    return new GitApprovalEditorAdapter(flow, file);
  }

  /** Review the saved file on disk against a Git base, normally HEAD. */
  async reviewSavedFile(baseRef = "HEAD"): Promise<GitReview> {
    if (this.file.isDirty) {
      throw new Error(
        "The editor reports unsaved changes. Save the file first or add a buffer-diff adapter.",
      );
    }
    return this.flow.createWorkingTreeReview(baseRef);
  }

  /** Review this file between two refs/commits. */
  async reviewCommits(
    baseRef: string,
    candidateRef: string,
  ): Promise<GitReview> {
    return this.flow.createReview(baseRef, candidateRef);
  }
}
