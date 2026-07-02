import {
  createDiffSession,
  resolveDiffHunk,
} from "../src/library/diff/diffSession";

function acceptAll(original: string, modified: string) {
  let session = createDiffSession("/tmp/x.txt", original, modified);
  let guard = 0;
  while (session.hunks.length > 0 && guard < 20) {
    session = resolveDiffHunk(session, session.hunks[0].id, "accept");
    guard++;
  }
  return { session, guard };
}

function rejectAll(original: string, modified: string) {
  let session = createDiffSession("/tmp/x.txt", original, modified);
  let guard = 0;
  while (session.hunks.length > 0 && guard < 20) {
    session = resolveDiffHunk(session, session.hunks[0].id, "reject");
    guard++;
  }
  return { session, guard };
}

const cases: Array<[string, string, string]> = [
  ["insert single blank line in middle", "a\nb\nc\n", "a\n\nb\nc\n"],
  ["insert blank line at EOF", "a\nb\n", "a\nb\n\n"],
  ["insert multiple blank lines in middle", "a\nb\n", "a\n\n\nb\n"],
  ["insert multiple blank lines at EOF", "a\nb\n", "a\nb\n\n\n"],
  ["remove single blank line", "a\n\nb\nc\n", "a\nb\nc\n"],
  ["remove multiple blank lines", "a\n\n\nb\n", "a\nb\n"],
  ["remove blank lines at EOF", "a\nb\n\n\n", "a\nb\n"],
  ["whitespace-only line becomes empty", "a\n    \nb\n", "a\n\nb\n"],
  ["empty line becomes whitespace-only", "a\n\nb\n", "a\n  \nb\n"],
  ["blank line insertion at top", "a\nb\n", "\na\nb\n"],
  ["blank-only file grows", "\n", "\n\n\n"],
  ["blank-only file shrinks", "\n\n\n", "\n"],
];

describe("diffSession accept-all converges for whitespace hunks", () => {
  test.each(cases)("%s", (_name, original, modified) => {
    const { session } = acceptAll(original, modified);
    expect(session.hunks.length).toBe(0);
    expect(session.originalContent).toBe(modified);
  });
});

describe("diffSession reject-all converges for whitespace hunks", () => {
  test.each(cases)("%s", (_name, original, modified) => {
    const { session } = rejectAll(original, modified);
    expect(session.hunks.length).toBe(0);
    expect(session.modifiedContent).toBe(original);
  });
});
