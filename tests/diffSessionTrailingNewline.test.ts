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
  ["simple w/ trailing newline", "a\nb\nc\n", "a\nB\nc\n"],
  ["modified adds trailing newline", "a\nb\nc", "a\nb\nc\n"],
  ["original had trailing, modified drops it", "a\nb\nc\n", "a\nb\nc"],
  ["new file (empty original)", "", "hello\nworld\n"],
  ["change at EOF, no trailing newline either side", "a\nb", "a\nB"],
  ["orig no trailing, mod has trailing", "a\nb", "a\nB\n"],
  [
    "multi hunk",
    "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n",
    "1\nX\n3\n4\n5\n6\n7\n8\nY\n10\n",
  ],
  ["CRLF file", "a\r\nb\r\nc\r\n", "a\r\nB\r\nc\r\n"],
  ["delete all content", "a\nb\nc\n", ""],
  ["pure insertion at top", "a\nb\n", "new\na\nb\n"],
  ["pure deletion at top", "new\na\nb\n", "a\nb\n"],
];

describe("diffSession accept-all converges", () => {
  test.each(cases)("%s", (_name, original, modified) => {
    const { session } = acceptAll(original, modified);
    expect(session.hunks.length).toBe(0);
    expect(session.originalContent).toBe(modified);
  });
});

describe("diffSession reject-all converges", () => {
  test.each(cases)("%s", (_name, original, modified) => {
    const { session } = rejectAll(original, modified);
    expect(session.hunks.length).toBe(0);
    expect(session.modifiedContent).toBe(original);
  });
});
