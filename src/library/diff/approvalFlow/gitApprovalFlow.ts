import { randomUUID } from "node:crypto";
import { mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simpleGit, type SimpleGit } from "simple-git";
import { hash, hashId, parseHunk, type ParsedHunk } from "./diffParser";
import {
  approveAllFiles,
  getApprovalStats,
  refreshReview,
  rejectAllFiles,
  setFileDecision,
  setHunkDecision,
} from "./reviewDecisions";
import type {
  ApprovalMode,
  FinalizeOptions,
  FinalizeResult,
  GitReview,
  GitScope,
  ReviewFile,
} from "./types";

interface ParsedFile extends ReviewFile {
  rawHeader: string;
  rawSection: string;
  hunks: ParsedHunk[];
}

interface ParsedReview {
  rawDiff: string;
  files: ParsedFile[];
}

/**
 * GitApprovalFlow
 *
 * Core approval engine for commit diffs or the current saved working tree.
 * The class can be created from a repository path, one file, or many files.
 */
export class GitApprovalFlow {
  private constructor(
    private readonly git: SimpleGit,
    public readonly repositoryRoot: string,
    private readonly scope: GitScope,
  ) {}

  /** Review an entire repository. */
  static async fromRepository(
    repositoryPath: string,
  ): Promise<GitApprovalFlow> {
    const start = resolve(repositoryPath);
    const root = await this.discoverRepository(start);
    return this.create(root, { type: "repository" });
  }

  /** Review a single file; the repository root is discovered automatically. */
  static async fromFile(filePath: string): Promise<GitApprovalFlow> {
    return this.fromFiles([filePath]);
  }

  /** Review a set of files. All files must belong to the same Git repository. */
  static async fromFiles(filePaths: string[]): Promise<GitApprovalFlow> {
    if (filePaths.length === 0) {
      throw new Error("At least one file is required.");
    }

    // `git rev-parse --show-toplevel` always returns a fully resolved
    // (symlink-free) path, but `resolve()` does not — e.g. macOS's tmp
    // directory is reached via a `/var` -> `/private/var` symlink. Resolve
    // every input file the same way so `relative(root, file)` and the
    // subsequent repository-root comparisons are apples-to-apples.
    const absoluteFiles = await Promise.all(
      filePaths.map((file) => this.realpathBestEffort(resolve(file))),
    );
    const firstStart = await this.directoryForPath(absoluteFiles[0]);
    const root = await this.discoverRepository(firstStart);

    const relativeFiles = await Promise.all(
      absoluteFiles.map(async (file, index) => {
        // Lexical containment under `root` is not sufficient: a file can be
        // lexically nested under `root` while actually belonging to a
        // different repository root (e.g. a submodule or a nested Git
        // repository), in which case the outer repository's diff/pathspec
        // machinery would silently omit or reject it. Re-discover each
        // file's own repository root (skipping the first file, whose root
        // *is* `root` by construction) and reject the whole set if they
        // don't all agree.
        if (index > 0) {
          const start = await this.directoryForPath(file);
          const fileRoot = await this.discoverRepository(start);
          if (fileRoot !== root) {
            throw new Error(
              `File belongs to a different Git repository ("${fileRoot}") than the rest of the set ("${root}"): ${file}`,
            );
          }
        }

        const relativePath = relative(root, file);
        if (
          relativePath === ".." ||
          relativePath.startsWith(`..${sep}`) ||
          isAbsolute(relativePath)
        ) {
          throw new Error(`File is outside Git repository: ${file}`);
        }
        return sep === "\\" ? relativePath.replaceAll("\\", "/") : relativePath;
      }),
    );

    return this.create(root, {
      type: "files",
      files: [...new Set(relativeFiles)],
    });
  }

  /**
   * Resolves symlinks in `path` where possible. IDEs may pass a new file
   * that does not exist on disk yet, in which case `realpath` fails; fall
   * back to resolving its parent directory (which should exist) and
   * rejoining the original basename.
   */
  private static async realpathBestEffort(path: string): Promise<string> {
    try {
      return await realpath(path);
    } catch {
      const resolvedDir = await realpath(dirname(path)).catch(() =>
        dirname(path),
      );
      return join(resolvedDir, basename(path));
    }
  }

  private static create(root: string, scope: GitScope): GitApprovalFlow {
    const git = simpleGit({
      baseDir: root,
      trimmed: false,
    });
    return new GitApprovalFlow(git, root, scope);
  }

  private static async discoverRepository(startPath: string): Promise<string> {
    const git = simpleGit({ baseDir: startPath, trimmed: true });
    try {
      return (await git.raw(["rev-parse", "--show-toplevel"])).trim();
    } catch (error) {
      throw new Error(`No Git repository found from: ${startPath}`, {
        cause: error,
      });
    }
  }

  private static async directoryForPath(path: string): Promise<string> {
    try {
      return (await stat(path)).isDirectory() ? path : dirname(path);
    } catch {
      // IDEs may pass a new file that does not exist yet. Its parent is still usable
      // for repository discovery, although untracked-file diffing is not automatic.
      return dirname(path);
    }
  }

  getScope(): GitScope {
    return structuredClone(this.scope);
  }

  /** Compare two immutable commits/refs. */
  async createReview(
    baseRef: string,
    candidateRef: string,
  ): Promise<GitReview> {
    const baseSha = await this.resolveCommit(baseRef);
    const candidateSha = await this.resolveCommit(candidateRef);
    const parsed = await this.createCommitParsedReview(baseSha, candidateSha);

    const review: GitReview = {
      id: randomUUID(),
      baseRef,
      baseSha,
      source: {
        type: "commit",
        candidateRef,
        candidateSha,
      },
      scope: this.getScope(),
      createdAt: new Date().toISOString(),
      status: "pending",
      files: parsed.files.map((file) => this.toPublicFile(file)),
    };

    refreshReview(review);
    return review;
  }

  /**
   * Compare the currently saved working tree to a base ref (HEAD by default).
   * This includes tracked staged + unstaged changes. Untracked files are not
   * included by `git diff <base>` and should be saved/added or handled separately.
   */
  async createWorkingTreeReview(baseRef = "HEAD"): Promise<GitReview> {
    const baseSha = await this.resolveCommit(baseRef);
    const parsed = await this.createWorkingTreeParsedReview(baseSha);

    const review: GitReview = {
      id: randomUUID(),
      baseRef,
      baseSha,
      source: {
        type: "working-tree",
        snapshotHash: hash(parsed.rawDiff),
      },
      scope: this.getScope(),
      createdAt: new Date().toISOString(),
      status: "pending",
      files: parsed.files.map((file) => this.toPublicFile(file)),
    };

    refreshReview(review);
    return review;
  }

  approveHunk(review: GitReview, hunkId: string): GitReview {
    this.assertScopeMatches(review);
    return setHunkDecision(review, hunkId, "approved");
  }

  rejectHunk(review: GitReview, hunkId: string): GitReview {
    this.assertScopeMatches(review);
    return setHunkDecision(review, hunkId, "rejected");
  }

  resetHunk(review: GitReview, hunkId: string): GitReview {
    this.assertScopeMatches(review);
    return setHunkDecision(review, hunkId, "pending");
  }

  approveFile(review: GitReview, fileId: string): GitReview {
    this.assertScopeMatches(review);
    return setFileDecision(review, fileId, "approved");
  }

  rejectFile(review: GitReview, fileId: string): GitReview {
    this.assertScopeMatches(review);
    return setFileDecision(review, fileId, "rejected");
  }

  resetFile(review: GitReview, fileId: string): GitReview {
    this.assertScopeMatches(review);
    return setFileDecision(review, fileId, "pending");
  }

  approveAll(review: GitReview): GitReview {
    this.assertScopeMatches(review);
    return approveAllFiles(review);
  }

  rejectAll(review: GitReview): GitReview {
    this.assertScopeMatches(review);
    return rejectAllFiles(review);
  }

  serialize(review: GitReview): string {
    return JSON.stringify(review, null, 2);
  }

  deserialize(json: string): GitReview {
    const review = JSON.parse(json) as GitReview;
    this.assertScopeMatches(review);
    refreshReview(review);
    return review;
  }

  /**
   * Create an approved branch from baseSha, apply only accepted changes, and commit.
   * The caller's current checkout is never switched because a temporary worktree is used.
   */
  async finalize(
    review: GitReview,
    options: FinalizeOptions = {},
  ): Promise<FinalizeResult> {
    this.assertScopeMatches(review);
    const status = refreshReview(review);
    if (status === "pending") {
      throw new Error(
        "Review cannot be finalized while decisions are pending.",
      );
    }

    const canonical = await this.getCanonicalReviewForFinalize(review);
    this.assertReviewMatchesCanonical(review, canonical);

    const patch = this.buildApprovedPatch(review, canonical);
    const stats = getApprovalStats(review);

    if (!patch.trim()) {
      return {
        reviewId: review.id,
        status,
        branch: null,
        commit: null,
        approvedFiles: 0,
        approvedHunks: 0,
        patch: "",
      };
    }

    const branchName = options.branchName ?? `review/${review.id}-approved`;
    const commitMessage =
      options.commitMessage ??
      `Apply approved changes from review ${review.id}`;

    await this.validateBranchName(branchName);
    const commit = await this.applyInTemporaryWorktree({
      baseSha: review.baseSha,
      branchName,
      patch,
      commitMessage,
    });

    return {
      reviewId: review.id,
      status,
      branch: branchName,
      commit,
      approvedFiles: stats.approvedFiles,
      approvedHunks: stats.approvedHunks,
      patch,
    };
  }

  private async getCanonicalReviewForFinalize(
    review: GitReview,
  ): Promise<ParsedReview> {
    if (review.source.type === "commit") {
      return this.createCommitParsedReview(
        review.baseSha,
        review.source.candidateSha,
      );
    }
    if (review.source.type !== "working-tree") {
      throw new Error(
        `GitApprovalFlow cannot finalize a "${review.source.type}" review.`,
      );
    }

    const current = await this.createWorkingTreeParsedReview(review.baseSha);
    const currentHash = hash(current.rawDiff);
    if (currentHash !== review.source.snapshotHash) {
      throw new Error(
        "Working tree changed after this review was created. Create a new review before finalizing.",
      );
    }
    return current;
  }

  private async createCommitParsedReview(
    baseSha: string,
    candidateSha: string,
  ): Promise<ParsedReview> {
    const rawDiff = await this.git.raw([
      "-c",
      "core.quotePath=false",
      "diff",
      "--full-index",
      "--binary",
      "--no-textconv",
      "--find-renames",
      "--find-copies",
      "--no-color",
      "--no-ext-diff",
      "--unified=3",
      baseSha,
      candidateSha,
      "--",
      ...this.getScopePathspecs(),
    ]);
    return { rawDiff, files: this.parseDiff(rawDiff) };
  }

  private async createWorkingTreeParsedReview(
    baseSha: string,
  ): Promise<ParsedReview> {
    const rawDiff = await this.git.raw([
      "-c",
      "core.quotePath=false",
      "diff",
      "--full-index",
      "--binary",
      "--no-textconv",
      "--find-renames",
      "--find-copies",
      "--no-color",
      "--no-ext-diff",
      "--unified=3",
      baseSha,
      "--",
      ...this.getScopePathspecs(),
    ]);
    return { rawDiff, files: this.parseDiff(rawDiff) };
  }

  private getScopePathspecs(): string[] {
    if (this.scope.type === "repository") return [];
    // Literal pathspecs prevent ':' and wildcard characters in real filenames
    // from being interpreted as Git pathspec magic.
    return this.scope.files.map((file) => `:(literal)${file}`);
  }

  private parseDiff(diff: string): ParsedFile[] {
    if (!diff.trim()) return [];
    const lines = diff.split("\n");
    const sections: string[][] = [];
    let current: string[] | null = null;

    for (const line of lines) {
      if (line.startsWith("diff --git ")) {
        if (current) sections.push(current);
        current = [line];
      } else if (current) {
        current.push(line);
      }
    }
    if (current) sections.push(current);
    return sections.map((section) => this.parseFileSection(section));
  }

  private parseFileSection(lines: string[]): ParsedFile {
    const hunkIndexes: number[] = [];
    lines.forEach((line, index) => {
      if (/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(line))
        hunkIndexes.push(index);
    });

    const firstHunk = hunkIndexes[0] ?? lines.length;
    const headerLines = lines.slice(0, firstHunk);
    const rawHeader = headerLines.join("\n");
    const rawSection = lines.join("\n");
    const oldPath = this.extractOldPath(headerLines);
    const newPath = this.extractNewPath(headerLines);
    const binary = lines.some(
      (line) => line === "GIT binary patch" || line.startsWith("Binary files "),
    );
    const atomicReason = this.getAtomicReason(
      headerLines,
      binary,
      hunkIndexes.length,
    );
    const approvalMode: ApprovalMode = atomicReason ? "file" : "hunk";

    const hunks: ParsedHunk[] = [];
    for (let i = 0; i < hunkIndexes.length; i++) {
      const start = hunkIndexes[i];
      const end = hunkIndexes[i + 1] ?? lines.length;
      hunks.push(parseHunk(lines.slice(start, end), oldPath, newPath));
    }

    const additions = hunks.reduce((sum, hunk) => sum + hunk.additions, 0);
    const deletions = hunks.reduce((sum, hunk) => sum + hunk.deletions, 0);
    const id = hashId(
      [oldPath ?? "", newPath ?? "", headerLines[0] ?? ""].join("\0"),
    );

    return {
      id,
      oldPath,
      newPath,
      additions,
      deletions,
      binary,
      approvalMode,
      decision: "pending",
      reason: atomicReason ?? undefined,
      hunks,
      rawHeader,
      rawSection,
    };
  }

  private getAtomicReason(
    header: string[],
    binary: boolean,
    hunkCount: number,
  ): string | null {
    if (binary) return "binary";
    if (
      header.some(
        (line) =>
          line.startsWith("rename from ") || line.startsWith("rename to "),
      )
    ) {
      return "rename";
    }
    if (
      header.some(
        (line) => line.startsWith("copy from ") || line.startsWith("copy to "),
      )
    ) {
      return "copy";
    }
    if (header.some((line) => line.startsWith("new file mode ")))
      return "new-file";
    if (header.some((line) => line.startsWith("deleted file mode ")))
      return "deleted-file";
    if (
      header.some(
        (line) => line.startsWith("old mode ") || line.startsWith("new mode "),
      )
    ) {
      return "mode-change";
    }
    if (header.some((line) => /\b160000\b/.test(line))) return "submodule";
    if (hunkCount === 0) return "metadata-only";
    return null;
  }

  private buildApprovedPatch(
    review: GitReview,
    canonical: ParsedReview,
  ): string {
    const sections: string[] = [];
    const submittedFiles = new Map(review.files.map((file) => [file.id, file]));

    for (const canonicalFile of canonical.files) {
      const submitted = submittedFiles.get(canonicalFile.id);
      if (!submitted)
        throw new Error(`Missing reviewed file ${canonicalFile.id}`);

      if (canonicalFile.approvalMode === "file") {
        if (submitted.decision === "approved") {
          sections.push(this.removeTrailingNewlines(canonicalFile.rawSection));
        }
        continue;
      }

      const submittedHunks = new Map(
        submitted.hunks.map((hunk) => [hunk.id, hunk]),
      );
      const approvedHunks = canonicalFile.hunks.filter(
        (canonicalHunk) =>
          submittedHunks.get(canonicalHunk.id)?.decision === "approved",
      );
      if (approvedHunks.length === 0) continue;

      sections.push(
        [
          this.removeTrailingNewlines(canonicalFile.rawHeader),
          ...approvedHunks.map((hunk) =>
            this.removeTrailingNewlines(hunk.rawPatch),
          ),
        ].join("\n"),
      );
    }

    return sections.length ? `${sections.join("\n")}\n` : "";
  }

  private assertReviewMatchesCanonical(
    review: GitReview,
    canonical: ParsedReview,
  ): void {
    if (review.files.length !== canonical.files.length) {
      throw new Error("Review structure no longer matches canonical Git diff.");
    }

    const reviewedFiles = new Map(review.files.map((file) => [file.id, file]));
    for (const canonicalFile of canonical.files) {
      const reviewed = reviewedFiles.get(canonicalFile.id);
      if (!reviewed)
        throw new Error(`Canonical file ${canonicalFile.id} is missing.`);
      if (reviewed.approvalMode !== canonicalFile.approvalMode) {
        throw new Error(`Approval mode mismatch for file ${canonicalFile.id}.`);
      }
      if (canonicalFile.approvalMode === "hunk") {
        const reviewedHunks = new Set(reviewed.hunks.map((hunk) => hunk.id));
        if (
          reviewed.hunks.length !== canonicalFile.hunks.length ||
          canonicalFile.hunks.some((hunk) => !reviewedHunks.has(hunk.id))
        ) {
          throw new Error(
            `Canonical hunks changed for file ${canonicalFile.id}.`,
          );
        }
      }
    }
  }

  private assertScopeMatches(review: GitReview): void {
    if (JSON.stringify(review.scope) !== JSON.stringify(this.scope)) {
      throw new Error(
        "Review scope does not match this GitApprovalFlow instance.",
      );
    }
  }

  private async applyInTemporaryWorktree(options: {
    baseSha: string;
    branchName: string;
    patch: string;
    commitMessage: string;
  }): Promise<string> {
    const tempRoot = await mkdtemp(join(tmpdir(), "git-approval-"));
    const worktreePath = join(tempRoot, "worktree");
    const patchPath = join(tempRoot, "approved.patch");
    let worktreeCreated = false;
    let succeeded = false;

    try {
      await writeFile(patchPath, options.patch, "utf8");
      await this.git.raw([
        "worktree",
        "add",
        "-b",
        options.branchName,
        worktreePath,
        options.baseSha,
      ]);
      worktreeCreated = true;

      const worktreeGit = simpleGit({ baseDir: worktreePath, trimmed: false });
      await worktreeGit.raw([
        "apply",
        "--check",
        "--index",
        "--binary",
        patchPath,
      ]);
      await worktreeGit.raw(["apply", "--index", "--binary", patchPath]);

      const staged = await worktreeGit.raw(["diff", "--cached", "--name-only"]);
      if (!staged.trim())
        throw new Error("Approved patch produced no staged changes.");

      // Skip pre-commit/commit-msg hooks: this flow's entire contract is
      // that the resulting commit contains exactly the approved hunks. A
      // pre-commit hook (e.g. lint-staged/prettier) could otherwise modify
      // and re-stage additional, unapproved content before the commit is
      // created.
      await worktreeGit.commit(options.commitMessage, ["--no-verify"]);
      const commit = (await worktreeGit.raw(["rev-parse", "HEAD"])).trim();
      succeeded = true;
      return commit;
    } finally {
      if (worktreeCreated) {
        await this.git
          .raw(["worktree", "remove", "--force", worktreePath])
          .catch(() => undefined);
        // `worktree add -b` always creates the branch even if a later step
        // (patch application, commit, etc.) fails. Left behind, that stale
        // branch (pointing at baseSha with no approved changes) would make a
        // retried finalize() with the same default branch name fail with
        // "branch already exists". Only delete on failure so a successful
        // finalize still returns a usable branch.
        if (!succeeded) {
          await this.git
            .raw(["branch", "-D", options.branchName])
            .catch(() => undefined);
        }
      }
      await rm(tempRoot, { recursive: true, force: true });
    }
  }

  private async resolveCommit(ref: string): Promise<string> {
    if (!ref || ref.startsWith("-"))
      throw new Error(`Invalid Git ref: "${ref}"`);
    return (
      await this.git.raw(["rev-parse", "--verify", `${ref}^{commit}`])
    ).trim();
  }

  private async validateBranchName(branch: string): Promise<void> {
    await this.git.raw(["check-ref-format", "--branch", branch]);
  }

  private extractOldPath(header: string[]): string | null {
    const line = header.find((item) => item.startsWith("--- "));
    if (line) return this.parsePatchPath(line.slice(4), "a/");
    const rename = header.find((item) => item.startsWith("rename from "));
    if (rename) return this.decodeGitPath(rename.slice("rename from ".length));
    const copy = header.find((item) => item.startsWith("copy from "));
    if (copy) return this.decodeGitPath(copy.slice("copy from ".length));
    return this.extractDiffGitPaths(header[0])?.oldPath ?? null;
  }

  private extractNewPath(header: string[]): string | null {
    const line = header.find((item) => item.startsWith("+++ "));
    if (line) return this.parsePatchPath(line.slice(4), "b/");
    const rename = header.find((item) => item.startsWith("rename to "));
    if (rename) return this.decodeGitPath(rename.slice("rename to ".length));
    const copy = header.find((item) => item.startsWith("copy to "));
    if (copy) return this.decodeGitPath(copy.slice("copy to ".length));
    return this.extractDiffGitPaths(header[0])?.newPath ?? null;
  }

  private parsePatchPath(raw: string, prefix: string): string | null {
    if (raw === "/dev/null") return null;
    const decoded = this.decodeGitPath(raw);
    return decoded.startsWith(prefix) ? decoded.slice(prefix.length) : decoded;
  }

  /**
   * Parses the "diff --git a/<old> b/<new>" header line. Used as a last
   * resort when there are no "---"/"+++" or rename/copy lines to consult
   * (e.g. binary files or mode-only changes).
   *
   * Git only C-quotes a path when it contains characters like control
   * bytes, backslashes, quotes, or (depending on core.quotePath) non-ASCII
   * bytes — a literal space alone is never quoted. That makes the header
   * genuinely ambiguous for unquoted paths containing spaces, since there
   * is no delimiter distinguishing where the old path ends and "b/<new>"
   * begins. However, Git only emits this ambiguous, unquoted-with-spaces
   * form when there is no rename/copy (old and new path are identical), so
   * we can resolve the ambiguity by requiring both halves to match once
   * the "b/" side is unwrapped.
   */
  private extractDiffGitPaths(
    line: string | undefined,
  ): { oldPath: string | null; newPath: string | null } | null {
    if (!line) return null;

    const simple =
      /^diff --git ("(?:\\.|[^"])*"|\S+) ("(?:\\.|[^"])*"|\S+)$/.exec(line);
    if (simple) {
      return {
        oldPath: this.stripAbPrefix(this.decodeGitPath(simple[1]), "a/"),
        newPath: this.stripAbPrefix(this.decodeGitPath(simple[2]), "b/"),
      };
    }

    const prefix = "diff --git a/";
    if (!line.startsWith(prefix)) return null;
    const remainder = line.slice(prefix.length);
    const marker = " b/";
    let searchFrom = 0;
    for (;;) {
      const markerIndex = remainder.indexOf(marker, searchFrom);
      if (markerIndex === -1) return null;
      const candidateOld = remainder.slice(0, markerIndex);
      const candidateNew = remainder.slice(markerIndex + marker.length);
      if (candidateOld === candidateNew) {
        return { oldPath: candidateOld, newPath: candidateNew };
      }
      searchFrom = markerIndex + 1;
    }
  }

  private stripAbPrefix(value: string, prefix: "a/" | "b/"): string {
    return value.startsWith(prefix) ? value.slice(2) : value;
  }

  private decodeGitPath(value: string): string {
    if (!value.startsWith('"')) return value;
    const inner = value.slice(1, -1);
    return inner.replace(
      /\\([0-7]{1,3}|[abtnvfr\\"'])/g,
      (_, escape: string) => {
        if (/^[0-7]{1,3}$/.test(escape))
          return String.fromCharCode(parseInt(escape, 8));
        const replacements: Record<string, string> = {
          a: "\x07",
          b: "\b",
          t: "\t",
          n: "\n",
          v: "\v",
          f: "\f",
          r: "\r",
          "\\": "\\",
          '"': '"',
          "'": "'",
        };
        return replacements[escape] ?? escape;
      },
    );
  }

  private toPublicFile(file: ParsedFile): ReviewFile {
    return {
      id: file.id,
      oldPath: file.oldPath,
      newPath: file.newPath,
      additions: file.additions,
      deletions: file.deletions,
      binary: file.binary,
      approvalMode: file.approvalMode,
      decision: file.decision,
      reason: file.reason,
      hunks: file.hunks.map(({ rawPatch: _rawPatch, ...hunk }) => hunk),
    };
  }

  private removeTrailingNewlines(value: string): string {
    return value.replace(/\n+$/, "");
  }
}
