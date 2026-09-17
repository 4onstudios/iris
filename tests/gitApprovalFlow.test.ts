/**
 * @jest-environment node
 */

import {
  chmod,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  unlink,
  writeFile,
} from "fs/promises";
import { tmpdir } from "os";
import { join, sep } from "path";
import { simpleGit, type SimpleGit } from "simple-git";
import { GitApprovalFlow } from "../src/library/diff/approvalFlow/gitApprovalFlow";

jest.setTimeout(60000);

const tempDirs: string[] = [];

async function createTestRepo(): Promise<{ root: string; git: SimpleGit }> {
  const root = await mkdtemp(join(tmpdir(), "git-approval-flow-test-"));
  tempDirs.push(root);

  const git = simpleGit({ baseDir: root, trimmed: false });
  await git.raw(["init", "--initial-branch=main"]);
  // Repo-local identity keeps the test hermetic and independent of the host's
  // global Git configuration.
  await git.raw(["config", "user.name", "Test User"]);
  await git.raw(["config", "user.email", "test@example.com"]);

  return { root, git };
}

async function writeFileAndCommit(
  git: SimpleGit,
  root: string,
  relativePath: string,
  content: string,
  message: string,
): Promise<string> {
  await writeFile(join(root, relativePath), content, "utf8");
  await git.raw(["add", "--", relativePath]);
  await git.commit(message);
  return (await git.raw(["rev-parse", "HEAD"])).trim();
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe("GitApprovalFlow.finalize", () => {
  test("approves all hunks/files and creates a branch + commit with the approved content", async () => {
    const { root, git } = await createTestRepo();
    await writeFileAndCommit(
      git,
      root,
      "greeting.txt",
      "hello\nworld\n",
      "initial commit",
    );

    await writeFile(join(root, "greeting.txt"), "hello\nthere\n", "utf8");

    const flow = await GitApprovalFlow.fromRepository(root);
    let review = await flow.createWorkingTreeReview();
    review = flow.approveAll(review);

    const result = await flow.finalize(review);

    expect(result.status).toBe("approved");
    expect(result.branch).toBe(`review/${review.id}-approved`);
    expect(result.commit).toEqual(expect.any(String));
    expect(result.approvedFiles).toBe(1);

    const committedContent = await git.raw([
      "show",
      `${result.commit}:greeting.txt`,
    ]);
    expect(committedContent).toBe("hello\nthere\n");

    // The original working tree/branch must be untouched.
    const currentBranch = (
      await git.raw(["rev-parse", "--abbrev-ref", "HEAD"])
    ).trim();
    expect(currentBranch).toBe("main");
    const originalFileOnDisk = await git.raw(["show", "HEAD:greeting.txt"]);
    expect(originalFileOnDisk).toBe("hello\nworld\n");
  });

  test("returns no branch/commit when everything is rejected", async () => {
    const { root, git } = await createTestRepo();
    await writeFileAndCommit(
      git,
      root,
      "greeting.txt",
      "hello\nworld\n",
      "initial commit",
    );
    await writeFile(join(root, "greeting.txt"), "hello\nthere\n", "utf8");

    const flow = await GitApprovalFlow.fromRepository(root);
    let review = await flow.createWorkingTreeReview();
    review = flow.rejectAll(review);

    const result = await flow.finalize(review);

    expect(result.status).toBe("rejected");
    expect(result.branch).toBeNull();
    expect(result.commit).toBeNull();
    expect(result.patch).toBe("");
    expect(result.approvedFiles).toBe(0);
    expect(result.approvedHunks).toBe(0);
  });

  test("finalizes only the approved hunk when partially approving a file with two separated hunks", async () => {
    const { root, git } = await createTestRepo();

    // Build enough unchanged context lines between the two changed regions so
    // `git diff --unified=3` parses them as two independent hunks.
    const contextBlock = Array.from(
      { length: 10 },
      (_, i) => `context-${i}`,
    ).join("\n");
    const original = [
      "top-line",
      contextBlock,
      "middle-original",
      contextBlock,
      "bottom-original",
    ].join("\n");
    const modified = [
      "top-line",
      contextBlock,
      "middle-changed",
      contextBlock,
      "bottom-changed",
    ].join("\n");

    await writeFileAndCommit(
      git,
      root,
      "notes.txt",
      `${original}\n`,
      "initial commit",
    );
    await writeFile(join(root, "notes.txt"), `${modified}\n`, "utf8");

    const flow = await GitApprovalFlow.fromRepository(root);
    let review = await flow.createWorkingTreeReview();

    const file = review.files[0];
    expect(file.approvalMode).toBe("hunk");
    expect(file.hunks.length).toBe(2);

    review = flow.approveHunk(review, file.hunks[0].id);
    review = flow.rejectHunk(review, file.hunks[1].id);

    const result = await flow.finalize(review);

    expect(result.status).toBe("partially-approved");
    expect(result.branch).not.toBeNull();
    expect(result.approvedHunks).toBe(1);

    const committedContent = await git.raw([
      "show",
      `${result.commit}:notes.txt`,
    ]);
    expect(committedContent).toContain("middle-changed");
    expect(committedContent).toContain("bottom-original");
    expect(committedContent).not.toContain("bottom-changed");
  });

  test("throws when the working tree changed after the review was created", async () => {
    const { root, git } = await createTestRepo();
    await writeFileAndCommit(
      git,
      root,
      "greeting.txt",
      "hello\nworld\n",
      "initial commit",
    );
    await writeFile(join(root, "greeting.txt"), "hello\nthere\n", "utf8");

    const flow = await GitApprovalFlow.fromRepository(root);
    let review = await flow.createWorkingTreeReview();
    review = flow.approveAll(review);

    // Mutate the working tree further, invalidating the review's snapshot.
    await writeFile(join(root, "greeting.txt"), "hello\nchanged-again\n", "utf8");

    await expect(flow.finalize(review)).rejects.toThrow(
      "Working tree changed after this review was created",
    );
  });
  test("deletes the stale branch after a failed finalize and allows a successful retry with the same review", async () => {
    const { root, git } = await createTestRepo();
    await writeFileAndCommit(
      git,
      root,
      "greeting.txt",
      "hello\nworld\n",
      "initial commit",
    );
    await writeFile(join(root, "greeting.txt"), "hello\nthere\n", "utf8");

    const flow = await GitApprovalFlow.fromRepository(root);
    let review = await flow.createWorkingTreeReview();
    review = flow.approveAll(review);

    const branchName = `review/${review.id}-approved`;

    // Break identity resolution via repo-local config only (not env vars):
    // `useConfigOnly` disables the OS-user/hostname guessing fallback, and
    // overriding user.name/user.email with empty strings makes Git reject
    // the identity outright, regardless of the host's own global config.
    // Because linked worktrees share the main repository's `.git/config`,
    // this reliably breaks the commit step inside the temporary worktree
    // that `finalize()` creates.
    await git.raw(["config", "user.useConfigOnly", "true"]);
    await git.raw(["config", "user.name", ""]);
    await git.raw(["config", "user.email", ""]);

    await expect(flow.finalize(review)).rejects.toThrow();

    // The failed attempt must not leave a stale branch or worktree behind.
    const branchList = await git.raw(["branch", "--list", branchName]);
    expect(branchList.trim()).toBe("");

    const worktreeList = await git.raw(["worktree", "list", "--porcelain"]);
    expect(worktreeList).not.toContain(branchName);

    // Restore a valid identity and retry with the *same* review (and
    // therefore the same default branch name); it must now succeed instead
    // of hitting "branch already exists".
    await git.raw(["config", "user.name", "Test User"]);
    await git.raw(["config", "user.email", "test@example.com"]);

    const result = await flow.finalize(review);

    expect(result.status).toBe("approved");
    expect(result.branch).toBe(branchName);
    expect(result.commit).toEqual(expect.any(String));

    const committedContent = await git.raw([
      "show",
      `${result.commit}:greeting.txt`,
    ]);
    expect(committedContent).toBe("hello\nthere\n");
  });

  test("parses old/new path for a mode-only change on a file whose name contains a space", async () => {
    const { root, git } = await createTestRepo();
    const relativePath = "foo bar.bin";
    await writeFile(join(root, relativePath), Buffer.from([0, 1, 2, 3]));
    await git.raw(["add", "--", relativePath]);
    await git.commit("add binary file with a space in its name");

    // A mode-only change (no content change) produces a diff with a
    // "diff --git a/<path> b/<path>" header and "old mode"/"new mode"
    // lines, but no "---"/"+++" lines. Because Git does not C-quote paths
    // for a literal space alone, the header itself is ambiguous and must
    // be resolved via the old==new symmetry fallback.
    await chmod(join(root, relativePath), 0o755);

    const flow = await GitApprovalFlow.fromRepository(root);
    const review = await flow.createWorkingTreeReview();

    expect(review.files).toHaveLength(1);
    expect(review.files[0].oldPath).toBe(relativePath);
    expect(review.files[0].newPath).toBe(relativePath);
  });

  test("does not run pre-commit hooks that could stage unapproved content", async () => {
    const { root, git } = await createTestRepo();
    await writeFileAndCommit(
      git,
      root,
      "greeting.txt",
      "hello\nworld\n",
      "initial commit",
    );

    // Simulate a lint-staged-style pre-commit hook that mutates and
    // re-stages tracked files. If GitApprovalFlow ran hooks during its
    // internal commit, this would silently smuggle unapproved content
    // into the resulting commit.
    const hookPath = join(root, ".git", "hooks", "pre-commit");
    await writeFile(
      hookPath,
      "#!/bin/sh\necho 'hacked' >> greeting.txt\ngit add greeting.txt\nexit 0\n",
      "utf8",
    );
    await chmod(hookPath, 0o755);

    await writeFile(join(root, "greeting.txt"), "hello\nthere\n", "utf8");

    const flow = await GitApprovalFlow.fromRepository(root);
    const review = flow.approveAll(await flow.createWorkingTreeReview());
    const result = await flow.finalize(review);

    const committedContent = await git.raw([
      "show",
      `${result.commit}:greeting.txt`,
    ]);
    expect(committedContent).toBe("hello\nthere\n");
  });

  test("finalizes only the approved hunk from an immutable commit-range review", async () => {
    const { root, git } = await createTestRepo();

    // Build enough unchanged context lines between the two changed regions so
    // `git diff --unified=3` parses them as two independent hunks.
    const contextBlock = Array.from(
      { length: 10 },
      (_, i) => `context-${i}`,
    ).join("\n");
    const original = [
      "top-line",
      contextBlock,
      "middle-original",
      contextBlock,
      "bottom-original",
    ].join("\n");
    const modified = [
      "top-line",
      contextBlock,
      "middle-changed",
      contextBlock,
      "bottom-changed",
    ].join("\n");

    const baseSha = await writeFileAndCommit(
      git,
      root,
      "notes.txt",
      `${original}\n`,
      "initial commit",
    );
    const candidateSha = await writeFileAndCommit(
      git,
      root,
      "notes.txt",
      `${modified}\n`,
      "candidate commit",
    );

    const flow = await GitApprovalFlow.fromRepository(root);
    let review = await flow.createReview(baseSha, candidateSha);

    expect(review.source.type).toBe("commit");
    expect(review.baseSha).toBe(baseSha);

    const file = review.files[0];
    expect(file.approvalMode).toBe("hunk");
    expect(file.hunks.length).toBe(2);

    review = flow.approveHunk(review, file.hunks[0].id);
    review = flow.rejectHunk(review, file.hunks[1].id);

    const result = await flow.finalize(review);

    expect(result.status).toBe("partially-approved");
    expect(result.branch).not.toBeNull();
    expect(result.approvedHunks).toBe(1);

    // The finalized branch must be built on top of `baseSha` (not the
    // candidate commit), containing only the approved hunk.
    const parentSha = (
      await git.raw(["rev-parse", `${result.commit}^`])
    ).trim();
    expect(parentSha).toBe(baseSha);

    const committedContent = await git.raw([
      "show",
      `${result.commit}:notes.txt`,
    ]);
    expect(committedContent).toContain("middle-changed");
    expect(committedContent).toContain("bottom-original");
    expect(committedContent).not.toContain("bottom-changed");
  });
});

describe("GitApprovalFlow.fromFiles", () => {
  test("rejects a file that is lexically nested under the root but belongs to a different (nested) Git repository", async () => {
    const { root, git } = await createTestRepo();
    await writeFileAndCommit(
      git,
      root,
      "outer.txt",
      "outer\n",
      "initial commit",
    );

    // A nested Git repository (e.g. a submodule checkout) inside `root`.
    // Files under it are lexically "inside" root but are not tracked by
    // the outer repository.
    const nestedRoot = join(root, "nested-repo");
    await mkdir(nestedRoot);
    const nestedGit = simpleGit({ baseDir: nestedRoot, trimmed: false });
    await nestedGit.raw(["init", "--initial-branch=main"]);
    await nestedGit.raw(["config", "user.name", "Test User"]);
    await nestedGit.raw(["config", "user.email", "test@example.com"]);
    await writeFileAndCommit(
      nestedGit,
      nestedRoot,
      "inner.txt",
      "inner\n",
      "nested initial commit",
    );

    await expect(
      GitApprovalFlow.fromFiles([
        join(root, "outer.txt"),
        join(nestedRoot, "inner.txt"),
      ]),
    ).rejects.toThrow(/different Git repository/);
  });

  test("accepts multiple files that all belong to the same repository", async () => {
    const { root, git } = await createTestRepo();
    await writeFileAndCommit(git, root, "a.txt", "a\n", "initial commit");
    await mkdir(join(root, "sub"));
    await writeFileAndCommit(
      git,
      root,
      "sub/b.txt",
      "b\n",
      "second commit",
    );

    const flow = await GitApprovalFlow.fromFiles([
      join(root, "a.txt"),
      join(root, "sub/b.txt"),
    ]);

    expect(flow.getScope()).toEqual({
      type: "files",
      files: ["a.txt", "sub/b.txt"],
    });
  });

  const testOnPosix = sep === "/" ? test : test.skip;
  testOnPosix(
    "preserves a backslash in a POSIX filename when creating pathspecs",
    async () => {
      const { root, git } = await createTestRepo();
      const fileName = "foo\\bar.txt";
      await writeFileAndCommit(
        git,
        root,
        fileName,
        "content\n",
        "initial commit",
      );

      const flow = await GitApprovalFlow.fromFile(join(root, fileName));

      expect(flow.getScope()).toEqual({
        type: "files",
        files: [fileName],
      });
    },
  );

  testOnPosix("preserves a tracked symlink as the scoped file", async () => {
    const { root, git } = await createTestRepo();
    await mkdir(join(root, "targets"));
    await writeFile(join(root, "targets/old.txt"), "old\n", "utf8");
    await writeFile(join(root, "targets/new.txt"), "new\n", "utf8");
    await symlink("targets/old.txt", join(root, "link.txt"));
    await git.raw([
      "add",
      "--",
      "targets/old.txt",
      "targets/new.txt",
      "link.txt",
    ]);
    await git.commit("initial commit");

    await unlink(join(root, "link.txt"));
    await symlink("targets/new.txt", join(root, "link.txt"));

    const flow = await GitApprovalFlow.fromFile(join(root, "link.txt"));
    const review = await flow.createWorkingTreeReview();

    expect(flow.getScope()).toEqual({
      type: "files",
      files: ["link.txt"],
    });
    expect(review.files).toHaveLength(1);
    expect(review.files[0].oldPath).toBe("link.txt");
    expect(review.files[0].newPath).toBe("link.txt");
  });

  testOnPosix(
    "discovers the outer repository for a tracked symlink to a directory",
    async () => {
      const { root, git } = await createTestRepo();
      const nestedRoot = join(root, "nested-repo");
      await mkdir(nestedRoot);
      const nestedGit = simpleGit({ baseDir: nestedRoot, trimmed: false });
      await nestedGit.raw(["init", "--initial-branch=main"]);
      await nestedGit.raw(["config", "user.name", "Test User"]);
      await nestedGit.raw(["config", "user.email", "test@example.com"]);
      await writeFileAndCommit(
        nestedGit,
        nestedRoot,
        "inner.txt",
        "inner\n",
        "nested initial commit",
      );

      const linkPath = join(root, "linked-repo");
      await symlink("nested-repo", linkPath);
      await git.raw(["add", "--", "linked-repo"]);
      await git.commit("track directory symlink");

      const flow = await GitApprovalFlow.fromFile(linkPath);

      expect(flow.repositoryRoot).toBe(
        (await git.raw(["rev-parse", "--show-toplevel"])).trim(),
      );
      expect(flow.getScope()).toEqual({
        type: "files",
        files: ["linked-repo"],
      });
    },
  );
});
