import {
  mapTimelineDiffsToModifiedDocumentEntries,
  buildSyntheticDiff,
} from "../src/library/chatEditingModifiedDocumentEntry";

describe("chatEditingModifiedDocumentEntry", () => {
  it("builds synthetic unified diff text", () => {
    const diff = buildSyntheticDiff("src/a.ts", "old\nline\n", "new\nline\n");

    expect(diff).toContain("--- a/src/a.ts");
    expect(diff).toContain("+++ b/src/a.ts");
    expect(diff).toContain("-old");
    expect(diff).toContain("+new");
  });

  it("maps non-identical timeline diffs into composer changes", () => {
    const changes = mapTimelineDiffsToModifiedDocumentEntries([
      {
        filePath: "src/a.ts",
        originalContent: "a\n",
        modifiedContent: "a\nb\n",
        added: 1,
        removed: 0,
        identical: false,
      },
      {
        filePath: "src/b.ts",
        originalContent: "x\n",
        modifiedContent: "x\n",
        added: 0,
        removed: 0,
        identical: true,
      },
    ]);

    expect(changes).toHaveLength(1);
    expect(changes[0].filePath).toBe("src/a.ts");
    expect(changes[0].linesAdded).toBe(1);
    expect(changes[0].linesRemoved).toBe(0);
    expect(changes[0].fileExisted).toBe(true);
    expect(changes[0].diff).toContain("--- a/src/a.ts");
  });
});
