import {
  clearDiffDedupKeysForFile,
  removePendingFileChange,
  shouldOpenDiffTab,
} from "../src/library/diffUndoGuards";

describe("diffUndoGuards", () => {
  describe("shouldOpenDiffTab", () => {
    it("allows manual open when filePath exists even without content/diff key", () => {
      expect(shouldOpenDiffTab({ filePath: "src/routes/App.tsx" })).toBe(true);
    });

    it("skips opening when normalized original and modified content are identical", () => {
      expect(
        shouldOpenDiffTab({
          filePath: "src/routes/App.tsx",
          originalContent: "line1\r\nline2\n",
          modifiedContent: "line1\nline2",
        }),
      ).toBe(false);
    });

    it("opens when normalized original and modified content differ", () => {
      expect(
        shouldOpenDiffTab({
          filePath: "src/routes/App.tsx",
          originalContent: "line1\nline2",
          modifiedContent: "line1\nline2 changed",
        }),
      ).toBe(true);
    });
  });

  describe("clearDiffDedupKeysForFile", () => {
    it("removes only keys for the requested file", () => {
      const keys = new Set<string>([
        "src/a.ts-123",
        "src/a.ts-456",
        "src/b.ts-999",
      ]);

      const removed = clearDiffDedupKeysForFile(keys, "src/a.ts");

      expect(removed).toBe(2);
      expect(keys.has("src/a.ts-123")).toBe(false);
      expect(keys.has("src/a.ts-456")).toBe(false);
      expect(keys.has("src/b.ts-999")).toBe(true);
    });
  });

  describe("removePendingFileChange", () => {
    it("removes only the undone file from pending changes", () => {
      const changes = [
        { filePath: "src/a.ts", linesAdded: 1 },
        { filePath: "src/b.ts", linesAdded: 2 },
      ];

      expect(removePendingFileChange(changes, "src/a.ts")).toEqual([
        { filePath: "src/b.ts", linesAdded: 2 },
      ]);
    });
  });
});
