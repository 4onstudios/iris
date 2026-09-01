/**
 * @jest-environment node
 */
import {
  parseMergeConflicts,
  resolveMergeConflictLines,
  areMergeConflictBlocksEqual,
  type MergeConflictBlock,
} from "../src/library/mergeConflicts";

describe("parseMergeConflicts", () => {
  it("parses a standard 2-way conflict block", () => {
    const text = [
      "before",
      "<<<<<<< HEAD",
      "current line 1",
      "current line 2",
      "=======",
      "incoming line 1",
      ">>>>>>> feature-branch",
      "after",
    ].join("\n");

    const blocks = parseMergeConflicts(text);
    expect(blocks).toHaveLength(1);
    const block = blocks[0];
    expect(block.startLine).toBe(2);
    expect(block.separatorLine).toBe(5);
    expect(block.endLine).toBe(7);
    expect(block.baseLine).toBeUndefined();
    expect(block.currentLabel).toBe("HEAD");
    expect(block.incomingLabel).toBe("feature-branch");
    expect(block.currentLines).toEqual(["current line 1", "current line 2"]);
    expect(block.incomingLines).toEqual(["incoming line 1"]);
  });

  it("parses a diff3-style block with a base/ancestor section", () => {
    const text = [
      "<<<<<<< HEAD",
      "current",
      "||||||| base",
      "ancestor",
      "=======",
      "incoming",
      ">>>>>>> branch",
    ].join("\n");

    const blocks = parseMergeConflicts(text);
    expect(blocks).toHaveLength(1);
    const block = blocks[0];
    expect(block.baseLine).toBe(3);
    expect(block.baseLines).toEqual(["ancestor"]);
    expect(block.currentLines).toEqual(["current"]);
    expect(block.incomingLines).toEqual(["incoming"]);
  });

  it("supports multiple conflict blocks in one document", () => {
    const text = [
      "<<<<<<< HEAD",
      "a-current",
      "=======",
      "a-incoming",
      ">>>>>>> branch-a",
      "middle",
      "<<<<<<< HEAD",
      "b-current",
      "=======",
      "b-incoming",
      ">>>>>>> branch-b",
    ].join("\n");

    const blocks = parseMergeConflicts(text);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].currentLines).toEqual(["a-current"]);
    expect(blocks[1].currentLines).toEqual(["b-current"]);
  });

  it("handles an empty current side", () => {
    const text = ["<<<<<<< HEAD", "=======", "incoming only", ">>>>>>> branch"].join("\n");
    const blocks = parseMergeConflicts(text);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].currentLines).toEqual([]);
    expect(blocks[0].incomingLines).toEqual(["incoming only"]);
  });

  it("handles an empty incoming side", () => {
    const text = ["<<<<<<< HEAD", "current only", "=======", ">>>>>>> branch"].join("\n");
    const blocks = parseMergeConflicts(text);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].currentLines).toEqual(["current only"]);
    expect(blocks[0].incomingLines).toEqual([]);
  });

  it("handles a conflict block that runs to end of file", () => {
    const text = ["before", "<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join(
      "\n",
    );
    const blocks = parseMergeConflicts(text);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].endLine).toBe(6);
  });

  it("ignores an unterminated block missing the separator", () => {
    const text = ["<<<<<<< HEAD", "current only, no separator or end"].join("\n");
    expect(parseMergeConflicts(text)).toEqual([]);
  });

  it("parses a CRLF-formatted document (Windows line endings)", () => {
    const text = [
      "before",
      "<<<<<<< HEAD",
      "current line 1",
      "current line 2",
      "=======",
      "incoming line 1",
      ">>>>>>> feature-branch",
      "after",
    ].join("\r\n");

    const blocks = parseMergeConflicts(text);
    expect(blocks).toHaveLength(1);
    const block = blocks[0];
    expect(block.startLine).toBe(2);
    expect(block.separatorLine).toBe(5);
    expect(block.endLine).toBe(7);
    expect(block.currentLabel).toBe("HEAD");
    expect(block.incomingLabel).toBe("feature-branch");
    // No stray carriage returns should leak into captured content lines.
    expect(block.currentLines).toEqual(["current line 1", "current line 2"]);
    expect(block.incomingLines).toEqual(["incoming line 1"]);
  });

  it("parses a CRLF-formatted diff3 block with a base/ancestor section", () => {
    const text = [
      "<<<<<<< HEAD",
      "current",
      "||||||| base",
      "ancestor",
      "=======",
      "incoming",
      ">>>>>>> branch",
    ].join("\r\n");

    const blocks = parseMergeConflicts(text);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].baseLines).toEqual(["ancestor"]);
    expect(blocks[0].currentLines).toEqual(["current"]);
    expect(blocks[0].incomingLines).toEqual(["incoming"]);
  });

  it("ignores an unterminated block missing the end marker", () => {
    const text = ["<<<<<<< HEAD", "current", "=======", "incoming, no end marker"].join("\n");
    expect(parseMergeConflicts(text)).toEqual([]);
  });

  it("does not misparse across a nested/unterminated start marker", () => {
    const text = [
      "<<<<<<< HEAD",
      "current",
      "<<<<<<< nested",
      "=======",
      "incoming",
      ">>>>>>> branch",
    ].join("\n");
    // The first block is abandoned because a nested start marker appears
    // before its separator; scanning resumes at the nested marker, which
    // then forms a valid, well-formed block on its own.
    const blocks = parseMergeConflicts(text);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].startLine).toBe(3);
    expect(blocks[0].currentLines).toEqual([]);
    expect(blocks[0].incomingLines).toEqual(["incoming"]);
  });

  it("treats an end marker before the separator as an invalid boundary", () => {
    const text = [
      "<<<<<<< HEAD",
      "partial, no separator yet",
      ">>>>>>> unrelated-end",
      "=======",
      "incoming",
      ">>>>>>> branch",
    ].join("\n");
    // The first (malformed) start marker must not combine with the later
    // unrelated separator/end into a bogus resolvable block.
    expect(parseMergeConflicts(text)).toEqual([]);
  });
});

describe("resolveMergeConflictLines", () => {
  const block: MergeConflictBlock = {
    startLine: 1,
    separatorLine: 3,
    endLine: 5,
    currentLines: ["current-a", "current-b"],
    incomingLines: ["incoming-a"],
  };

  it("resolves to the current side", () => {
    expect(resolveMergeConflictLines(block, "current")).toEqual(["current-a", "current-b"]);
  });

  it("resolves to the incoming side", () => {
    expect(resolveMergeConflictLines(block, "incoming")).toEqual(["incoming-a"]);
  });

  it("resolves to both sides concatenated", () => {
    expect(resolveMergeConflictLines(block, "both")).toEqual([
      "current-a",
      "current-b",
      "incoming-a",
    ]);
  });
});

describe("areMergeConflictBlocksEqual", () => {
  const makeBlock = (overrides: Partial<MergeConflictBlock> = {}): MergeConflictBlock => ({
    startLine: 1,
    separatorLine: 3,
    endLine: 5,
    currentLines: ["current-a"],
    incomingLines: ["incoming-a"],
    ...overrides,
  });

  it("treats identical empty arrays as equal", () => {
    expect(areMergeConflictBlocksEqual([], [])).toBe(true);
  });

  it("treats structurally identical blocks (different array instances) as equal", () => {
    expect(areMergeConflictBlocksEqual([makeBlock()], [makeBlock()])).toBe(true);
  });

  it("detects a different number of blocks", () => {
    expect(areMergeConflictBlocksEqual([makeBlock()], [makeBlock(), makeBlock({ startLine: 10 })])).toBe(
      false,
    );
  });

  it("detects a moved start-marker line", () => {
    expect(areMergeConflictBlocksEqual([makeBlock()], [makeBlock({ startLine: 2 })])).toBe(false);
  });

  it("ignores changed current/incoming line content when the start line is unchanged", () => {
    // Editing inside an unresolved conflict changes captured line content on
    // every keystroke while the conflict's start line stays put; the
    // navigator only renders block count/start lines, so this must stay
    // "equal" to avoid rerendering CodeEditor on every keystroke.
    expect(
      areMergeConflictBlocksEqual([makeBlock()], [makeBlock({ currentLines: ["current-b"] })]),
    ).toBe(true);
  });

  it("ignores an unchanged separator/end line when the start line is unchanged", () => {
    expect(areMergeConflictBlocksEqual([makeBlock()], [makeBlock({ endLine: 6 })])).toBe(true);
  });
});
