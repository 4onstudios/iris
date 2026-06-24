import {
  clearDiffDedupKeysForFile,
  removeDiffTabEntry,
  removeFileDiffStateEntry,
  removePendingFileChange,
  resolveDiffTabContents,
  shouldOpenDiffTab,
} from "../src/library/diff";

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

    it("removes matching pending file change when paths differ by absolute prefix", () => {
      const changes = [
        {
          filePath: "/Users/uka.osim/iris/src/components/GitDiffEditor.tsx",
          linesAdded: 3,
        },
        { filePath: "src/routes/App.tsx", linesAdded: 1 },
      ];

      expect(
        removePendingFileChange(changes, "file:///Users/uka.osim/iris/src/components/GitDiffEditor.tsx"),
      ).toEqual([{ filePath: "src/routes/App.tsx", linesAdded: 1 }]);
    });

    describe("close-path cleanup helpers", () => {
      it("removes diff:// entry for the target file", () => {
        const tabs = {
          "diff://src/a.ts": { filePath: "src/a.ts" },
          "diff://src/b.ts": { filePath: "src/b.ts" },
        };

        expect(removeDiffTabEntry(tabs, "src/a.ts")).toEqual({
          "diff://src/b.ts": { filePath: "src/b.ts" },
        });
      });

      it("removes only the target file key from per-file diff state maps", () => {
        const revealState = {
          "src/a.ts": { block1: { top: 1, bottom: 0 } },
          "src/b.ts": { block2: { top: 0, bottom: 2 } },
        };

        expect(removeFileDiffStateEntry(revealState, "src/a.ts")).toEqual({
          "src/b.ts": { block2: { top: 0, bottom: 2 } },
        });
      });
    });
  });

  describe("resolveDiffTabContents", () => {
    it("prefers full-file baseline and latest content over snippet payloads", () => {
      expect(
        resolveDiffTabContents({
          payloadOriginal: "const answer = 41;\n",
          payloadModified: "const answer = 42;\n",
          baselineOriginal: "function main() {\n  const answer = 41;\n}\n",
          latestModified: "function main() {\n  const answer = 42;\n}\n",
        }),
      ).toEqual({
        originalContent: "function main() {\n  const answer = 41;\n}\n",
        modifiedContent: "function main() {\n  const answer = 42;\n}\n",
      });
    });

    it("falls back to payload content when full-file context is unavailable", () => {
      expect(
        resolveDiffTabContents({
          payloadOriginal: "old\n",
          payloadModified: "new\n",
          baselineOriginal: undefined,
          latestModified: undefined,
        }),
      ).toEqual({
        originalContent: "old\n",
        modifiedContent: "new\n",
      });
    });

    it("reconstructs full original content from full modified content and snippet payload", () => {
      const fullModified =
        "# Title\n\nA lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.\n\nMore docs here.\n";

      expect(
        resolveDiffTabContents({
          payloadOriginal: "A lightweight **Redis-backed task scheduler** written in Rust.",
          payloadModified:
            "A lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.",
          baselineOriginal: undefined,
          latestModified: fullModified,
        }),
      ).toEqual({
        originalContent:
          "# Title\n\nA lightweight **Redis-backed task scheduler** written in Rust.\n\nMore docs here.\n",
        modifiedContent: fullModified,
      });
    });

    it("uses defaultContent as the modified-side full file source when provided", () => {
      expect(
        resolveDiffTabContents({
          payloadOriginal: "A lightweight **Redis-backed task scheduler** written in Rust.",
          payloadModified:
            "A lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.",
          defaultContent:
            "# Title\n\nA lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.\n\nMore docs here.\n",
          baselineOriginal: undefined,
          latestModified: undefined,
        }),
      ).toEqual({
        originalContent:
          "# Title\n\nA lightweight **Redis-backed task scheduler** written in Rust.\n\nMore docs here.\n",
        modifiedContent:
          "# Title\n\nA lightweight **Redis-backed task scheduler and HTTP worker** written in Rust.\n\nMore docs here.\n",
      });
    });

    it("prefers payloadModified when latestModified is stale and equals baseline", () => {
      expect(
        resolveDiffTabContents({
          payloadModified: "line1\nline2\nnext-pass\n",
          baselineOriginal: "line1\nline2\npartially-kept\n",
          latestModified: "line1\nline2\npartially-kept\n",
        }),
      ).toEqual({
        originalContent: "line1\nline2\npartially-kept\n",
        modifiedContent: "line1\nline2\nnext-pass\n",
      });
    });

    it("uses authoritative payload sides when the open file's snapshot is stale (reversed scenario)", () => {
      const oldContent = "line1\nline2\nold-line\nline4\n";
      const newContent = "line1\nline2\nnew-line\nline4\n";

      // File is open in focus: defaultContent + latestModified are the editor's
      // PRE-write snapshot (still the old content) and must NOT override the
      // authoritative new content carried by the payload.
      expect(
        resolveDiffTabContents({
          payloadOriginal: oldContent,
          payloadModified: newContent,
          defaultContent: oldContent,
          baselineOriginal: oldContent,
          latestModified: oldContent,
        }),
      ).toEqual({
        originalContent: oldContent,
        modifiedContent: newContent,
      });
    });
  });
});
