import { normalizeFormattingEdits } from "../src/library/lsp/edits";

describe("normalizeFormattingEdits", () => {
  it("converts standard LSP TextEdit ranges to 1-based Monaco ranges", () => {
    const result = normalizeFormattingEdits([
      {
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 4 },
        },
        newText: "const",
      },
    ]);

    expect(result).toEqual([
      {
        startLine: 1,
        startCharacter: 1,
        endLine: 1,
        endCharacter: 5,
        newText: "const",
      },
    ]);
  });

  it("passes through legacy 1-based edit shape", () => {
    const result = normalizeFormattingEdits([
      {
        startLine: 3,
        startCharacter: 2,
        endLine: 3,
        endCharacter: 8,
        newText: "value",
      },
    ]);

    expect(result).toEqual([
      {
        startLine: 3,
        startCharacter: 2,
        endLine: 3,
        endCharacter: 8,
        newText: "value",
      },
    ]);
  });

  it("returns only valid edits", () => {
    const result = normalizeFormattingEdits([
      {
        range: {
          start: { line: 1, character: 1 },
          end: { line: 1, character: 2 },
        },
        newText: "x",
      },
      {
        range: {
          start: { line: "bad", character: 1 },
          end: { line: 1, character: 2 },
        },
        newText: "y",
      },
    ] as unknown[]);

    expect(result).toHaveLength(1);
    expect(result[0]?.newText).toBe("x");
  });
});
