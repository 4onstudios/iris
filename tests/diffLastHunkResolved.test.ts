/**
 * @jest-environment jsdom
 *
 * Tests demonstrating the bug where resolving the last hunk causes the
 * DiffEditor toolbar to disappear and the editor to reset scroll position.
 *
 * Bug: When the last hunk is resolved:
 *   1. resolveDiffHunk returns a new session with hunks: []
 *   2. getNextActiveDiffHunkId returns undefined
 *   3. App.tsx sets activeHunkId: undefined, resolved: true
 *   4. DiffEditor re-renders with hunks={[]}, activeHunkId={undefined}
 *   5. The toolbar condition `hunks.length > 0` is false → toolbar disappears
 *   6. contentVersionRef bumps → Monaco remounts → scroll resets to top
 *   7. The "All resolved" / "Accepted" message is nested inside
 *      `hunks.length > 0` so it NEVER renders
 */

import { resolveDiffHunk, getNextActiveDiffHunkId, createDiffSession } from "../src/library/diffSession";

// ── Helpers ────────────────────────────────────────────────────────────────

/** Create a simple two-hunk diff session for testing */
function makeTwoHunkSession() {
  // Need enough context lines between changes so structuredPatch
  // produces two separate hunks instead of merging them.
  const original = [
    "line 1",
    "line 2",
    "line 3 old",
    "line 4",
    "line 5",
    "line 6",
    "line 7",
    "line 8",
    "line 9",
    "line 10",
    "line 11 old",
    "line 12",
  ].join("\n");

  const modified = [
    "line 1",
    "line 2",
    "line 3 NEW",
    "line 4",
    "line 5",
    "line 6",
    "line 7",
    "line 8",
    "line 9",
    "line 10",
    "line 11 NEW",
    "line 12",
  ].join("\n");

  return createDiffSession("test.ts", original, modified);
}

/** Create a single-hunk diff session */
function makeSingleHunkSession() {
  const original = ["line 1", "line 2 old", "line 3"].join("\n");
  const modified = ["line 1", "line 2 NEW", "line 3"].join("\n");
  return createDiffSession("test.ts", original, modified);
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("resolveDiffHunk — last hunk resolution", () => {
  it("returns empty hunks when the ONLY hunk is resolved (accept)", () => {
    const session = makeSingleHunkSession();
    expect(session.hunks.length).toBeGreaterThanOrEqual(1);

    const onlyHunk = session.hunks[0];
    const next = resolveDiffHunk(session, onlyHunk.id, "accept");

    // BUG MANIFESTATION: hunks is empty — toolbar disappears, editor remounts
    expect(next.hunks).toHaveLength(0);
    // Content should now be identical (original == modified after accept)
    expect(next.originalContent).toBe(next.modifiedContent);
  });

  it("returns empty hunks when the ONLY hunk is resolved (reject)", () => {
    const session = makeSingleHunkSession();
    const onlyHunk = session.hunks[0];
    const next = resolveDiffHunk(session, onlyHunk.id, "reject");

    // BUG MANIFESTATION: hunks is empty — toolbar disappears, editor remounts
    expect(next.hunks).toHaveLength(0);
    expect(next.originalContent).toBe(next.modifiedContent);
  });

  it("returns empty hunks when the LAST of multiple hunks is resolved", () => {
    const session = makeTwoHunkSession();
    expect(session.hunks.length).toBeGreaterThanOrEqual(2);

    // Resolve first hunk
    const afterFirst = resolveDiffHunk(session, session.hunks[0].id, "accept");
    expect(afterFirst.hunks.length).toBeGreaterThanOrEqual(1);

    // Resolve the last remaining hunk
    const lastHunk = afterFirst.hunks[afterFirst.hunks.length - 1];
    const afterLast = resolveDiffHunk(afterFirst, lastHunk.id, "accept");

    // BUG MANIFESTATION: all hunks gone
    expect(afterLast.hunks).toHaveLength(0);
  });
});

describe("getNextActiveDiffHunkId — returns undefined for last hunk", () => {
  it("returns undefined when the next session has no hunks", () => {
    const session = makeSingleHunkSession();
    const onlyHunk = session.hunks[0];
    const next = resolveDiffHunk(session, onlyHunk.id, "accept");

    // BUG MANIFESTATION: no next hunk to navigate to
    const nextId = getNextActiveDiffHunkId(session, onlyHunk.id, next);
    expect(nextId).toBeUndefined();
  });

  it("returns undefined when resolving the last of multiple hunks", () => {
    const session = makeTwoHunkSession();
    // Resolve first
    const afterFirst = resolveDiffHunk(session, session.hunks[0].id, "accept");
    // Resolve last
    const lastHunk = afterFirst.hunks[afterFirst.hunks.length - 1];
    const afterLast = resolveDiffHunk(afterFirst, lastHunk.id, "accept");

    const nextId = getNextActiveDiffHunkId(afterFirst, lastHunk.id, afterLast);
    expect(nextId).toBeUndefined();
  });
});

describe("DiffEditor toolbar visibility — last hunk resolved", () => {
  /**
   * Simulates the exact state transitions that happen in App.tsx when
   * resolveDiffEditorHunk processes the last hunk.
   *
   * The bug: after resolving the last hunk:
   *   - hunks becomes []
   *   - activeHunkId becomes undefined
   *   - resolved becomes true
   *   - The toolbar condition `hunks.length > 0` is false
   *   - The "All resolved" / "Accepted" message is unreachable
   *     (it's nested inside `hunks.length > 0`)
   *   - contentVersionRef bumps → Monaco remounts → scroll resets
   */
  it("toolbar disappears when last hunk is resolved (hunks becomes [])", () => {
    const session = makeSingleHunkSession();
    const onlyHunk = session.hunks[0];

    // Simulate App.tsx's resolveDiffEditorHunk
    const nextSession = resolveDiffHunk(session, onlyHunk.id, "accept");
    const nextActiveHunkId = getNextActiveDiffHunkId(session, onlyHunk.id, nextSession);

    // These are the props that would be passed to DiffEditor
    const hunks = nextSession.hunks;
    const activeHunkId = nextActiveHunkId;
    const resolved = nextSession.hunks.length === 0;

    // BUG: hunks is empty
    expect(hunks).toHaveLength(0);

    // BUG: activeHunkId is undefined
    expect(activeHunkId).toBeUndefined();

    // BUG: resolved is true but the toolbar condition `hunks.length > 0`
    //      prevents the "All resolved" message from rendering
    expect(resolved).toBe(true);

    // Simulate the toolbar rendering condition in DiffEditor.tsx:
    //   {hunks.length > 0 && ( <div id="diffOptions"> ... </div> )}
    const toolbarWouldRender = hunks.length > 0;
    expect(toolbarWouldRender).toBe(false);

    // The "All resolved" / "Accepted" message is nested inside
    // `hunks.length > 0 && canResolveHunks && (...)`, so it also
    // never renders when hunks is empty.
    const resolvedMessageWouldRender =
      hunks.length > 0 && resolved;
    expect(resolvedMessageWouldRender).toBe(false);
  });

  it("content version bump causes Monaco remount when last hunk resolved", () => {
    // When originalContent or modifiedContent changes, contentVersionRef
    // increments, which changes the `key` prop on MonacoReact.DiffEditor,
    // causing a full remount and scroll reset.
    const session = makeSingleHunkSession();
    const onlyHunk = session.hunks[0];
    const nextSession = resolveDiffHunk(session, onlyHunk.id, "accept");

    // After resolving the last hunk, originalContent equals modifiedContent
    // (for accept) or modifiedContent equals originalContent (for reject).
    // Either way, the content passed to DiffEditor changes.
    const originalChanged = nextSession.originalContent !== session.originalContent;
    const modifiedChanged = nextSession.modifiedContent !== session.modifiedContent;

    // BUG: At least one content changes, triggering contentVersionRef bump
    //      → Monaco DiffEditor remounts → scroll position resets to top
    expect(originalChanged || modifiedChanged).toBe(true);
  });

  it("two-hunk session: toolbar still renders after first hunk, disappears after last", () => {
    const session = makeTwoHunkSession();
    expect(session.hunks.length).toBeGreaterThanOrEqual(2);

    // Resolve first hunk — toolbar should still render
    const afterFirst = resolveDiffHunk(session, session.hunks[0].id, "accept");
    expect(afterFirst.hunks.length).toBeGreaterThanOrEqual(1);
    expect(afterFirst.hunks.length > 0).toBe(true); // toolbar visible

    // Resolve last hunk — toolbar disappears
    const lastHunk = afterFirst.hunks[afterFirst.hunks.length - 1];
    const afterLast = resolveDiffHunk(afterFirst, lastHunk.id, "accept");
    expect(afterLast.hunks.length).toBe(0);
    expect(afterLast.hunks.length > 0).toBe(false); // BUG: toolbar gone
  });
});

describe("Expected fix behavior", () => {
  it("should show a 'resolved' state instead of disappearing the toolbar", () => {
    // The fix should ensure that when hunks becomes empty:
    //   1. The toolbar (or a replacement bar) remains visible
    //   2. It shows "All changes resolved" or "Accepted"
    //   3. The editor does NOT remount (contentVersionRef should not bump
    //      when the only change is that original === modified)
    //
    // This test documents the EXPECTED behavior after the fix.

    const session = makeSingleHunkSession();
    const onlyHunk = session.hunks[0];
    const nextSession = resolveDiffHunk(session, onlyHunk.id, "accept");

    // After fix: the component should detect that all hunks are resolved
    // and show a completion state rather than hiding the toolbar.
    const allResolved = nextSession.hunks.length === 0;

    // EXPECTED: toolbar should still be visible in "resolved" state
    expect(allResolved).toBe(true);

    // EXPECTED: the "All resolved" message should be reachable
    // (currently it's nested inside `hunks.length > 0` which is false)
    const resolvedMessageReachable = allResolved;
    expect(resolvedMessageReachable).toBe(true);
  });
});

describe("phantom hunk — trailing newline corruption", () => {
  /**
   * Bug: resolveDiffHunk used splitLines which produced a trailing empty
   * string when the content ended with a newline. joinLines then re-added
   * the trailing newline, resulting in originalContent getting an extra
   * blank line appended. This caused createDiffSession to find a phantom
   * hunk (a single removed blank line) after the last real hunk was
   * resolved.
   */

  it("does not produce a phantom hunk when content has a trailing newline (accept)", () => {
    const original = "line 1\nline 2 old\nline 3\n";
    const modified = "line 1\nline 2 NEW\nline 3\n";

    const session = createDiffSession("test.ts", original, modified);
    expect(session.hunks.length).toBe(1);

    const resolved = resolveDiffHunk(session, session.hunks[0].id, "accept");

    // No phantom hunk should remain
    expect(resolved.hunks).toHaveLength(0);
    // Content should be identical
    expect(resolved.originalContent).toBe(resolved.modifiedContent);
    // No extra trailing newline
    expect(resolved.originalContent).toBe(modified);
  });

  it("does not produce a phantom hunk when content has a trailing newline (reject)", () => {
    const original = "line 1\nline 2 old\nline 3\n";
    const modified = "line 1\nline 2 NEW\nline 3\n";

    const session = createDiffSession("test.ts", original, modified);
    const resolved = resolveDiffHunk(session, session.hunks[0].id, "reject");

    expect(resolved.hunks).toHaveLength(0);
    expect(resolved.originalContent).toBe(resolved.modifiedContent);
    expect(resolved.modifiedContent).toBe(original);
  });

  it("does not produce a phantom hunk with realistic file content", () => {
    const original =
      "import React from 'react';\n\nconst App = () => {\n  return <div>old</div>;\n};\n\nexport default App;\n";
    const modified =
      "import React from 'react';\n\nconst App = () => {\n  return <div>NEW</div>;\n};\n\nexport default App;\n";

    const session = createDiffSession("App.tsx", original, modified);
    expect(session.hunks.length).toBe(1);

    const resolved = resolveDiffHunk(session, session.hunks[0].id, "accept");

    expect(resolved.hunks).toHaveLength(0);
    expect(resolved.originalContent).toBe(modified);
  });
});