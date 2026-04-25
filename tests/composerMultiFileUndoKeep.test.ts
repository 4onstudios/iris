/**
 * Tests for multi-file keep-all / undo-all logic from handleComposerKeepAll
 * and handleComposerUndoAll in ChatBot.tsx.
 *
 * These handlers iterate over currentFileChanges and emit one CLOSE_DIFF_TAB
 * event per file, then emit a summary event (CHANGES_ACCEPTED / CHANGES_UNDONE).
 * The logic is replicated directly to verify payload shape and edge cases.
 */

interface FileChange {
  filePath: string;
  oldContent?: string;
  newContent?: string;
  fileExisted?: boolean;
}

interface CloseDiffTabAcceptPayload {
  filePath: string;
  accept: true;
  newContent: string;
}

interface CloseDiffTabRevertPayload {
  filePath: string;
  revert: true;
  oldContent: string | undefined;
  fileExisted: boolean;
}

/** Replicates handleComposerKeepAll payload building */
function buildKeepAllPayloads(files: FileChange[]): CloseDiffTabAcceptPayload[] {
  return files.map((file) => ({
    filePath: file.filePath,
    accept: true,
    newContent: file.newContent || "",
  }));
}

/** Replicates handleComposerUndoAll payload building */
function buildUndoAllPayloads(files: FileChange[]): CloseDiffTabRevertPayload[] {
  return files.map((file) => ({
    filePath: file.filePath,
    revert: true,
    oldContent: file.oldContent,
    fileExisted: file.fileExisted !== false,
  }));
}

// ─── keep-all ────────────────────────────────────────────────────────────────

describe("handleComposerKeepAll — payload shape", () => {
  it("emits one payload per file", () => {
    const files: FileChange[] = [
      { filePath: "src/a.ts", newContent: "content-a" },
      { filePath: "src/b.ts", newContent: "content-b" },
      { filePath: "src/c.ts", newContent: "content-c" },
    ];

    const payloads = buildKeepAllPayloads(files);

    expect(payloads).toHaveLength(3);
  });

  it("sets accept:true and newContent for each file", () => {
    const files: FileChange[] = [
      { filePath: "src/a.ts", newContent: "new-a" },
      { filePath: "src/b.ts", newContent: "new-b" },
    ];

    const payloads = buildKeepAllPayloads(files);

    payloads.forEach((p, i) => {
      expect(p.filePath).toBe(files[i].filePath);
      expect(p.accept).toBe(true);
      expect(p.newContent).toBe(files[i].newContent);
    });
  });

  it("falls back to empty string when newContent is undefined", () => {
    const files: FileChange[] = [{ filePath: "src/a.ts" }]; // no newContent

    const [payload] = buildKeepAllPayloads(files);

    expect(payload.newContent).toBe("");
  });

  it("produces no payloads for an empty changes list", () => {
    const payloads = buildKeepAllPayloads([]);
    expect(payloads).toHaveLength(0);
  });
});

// ─── undo-all ────────────────────────────────────────────────────────────────

describe("handleComposerUndoAll — payload shape", () => {
  it("emits one payload per file", () => {
    const files: FileChange[] = [
      { filePath: "src/a.ts", oldContent: "old-a", fileExisted: true },
      { filePath: "src/b.ts", oldContent: "old-b", fileExisted: true },
    ];

    const payloads = buildUndoAllPayloads(files);

    expect(payloads).toHaveLength(2);
  });

  it("sets revert:true, oldContent and fileExisted for each file", () => {
    const files: FileChange[] = [
      { filePath: "src/a.ts", oldContent: "old-a", fileExisted: true },
      { filePath: "src/b.ts", oldContent: "old-b", fileExisted: false },
    ];

    const payloads = buildUndoAllPayloads(files);

    expect(payloads[0]).toMatchObject({ filePath: "src/a.ts", revert: true, oldContent: "old-a", fileExisted: true });
    expect(payloads[1]).toMatchObject({ filePath: "src/b.ts", revert: true, oldContent: "old-b", fileExisted: false });
  });

  it("defaults fileExisted to true when the field is absent (new file created by agent)", () => {
    const files: FileChange[] = [
      { filePath: "src/new.ts", oldContent: "" /* fileExisted not set */ },
    ];

    const [payload] = buildUndoAllPayloads(files);

    expect(payload.fileExisted).toBe(true);
  });

  it("preserves fileExisted:false when agent explicitly created the file (delete on undo)", () => {
    const files: FileChange[] = [
      { filePath: "src/new.ts", oldContent: "", fileExisted: false },
    ];

    const [payload] = buildUndoAllPayloads(files);

    expect(payload.fileExisted).toBe(false);
  });

  it("produces no payloads for an empty changes list", () => {
    const payloads = buildUndoAllPayloads([]);
    expect(payloads).toHaveLength(0);
  });
});

// ─── mixed multi-file scenarios ───────────────────────────────────────────────

describe("multi-file mixed scenarios", () => {
  it("keep-all: handles mix of files with and without newContent", () => {
    const files: FileChange[] = [
      { filePath: "src/a.ts", newContent: "updated" },
      { filePath: "src/b.ts" }, // newContent omitted
    ];

    const payloads = buildKeepAllPayloads(files);

    expect(payloads[0].newContent).toBe("updated");
    expect(payloads[1].newContent).toBe("");
  });

  it("undo-all: handles mix of existing and newly created files", () => {
    const files: FileChange[] = [
      { filePath: "src/existing.ts", oldContent: "old", fileExisted: true },
      { filePath: "src/created.ts", oldContent: "", fileExisted: false },
    ];

    const payloads = buildUndoAllPayloads(files);

    expect(payloads[0].fileExisted).toBe(true);
    expect(payloads[1].fileExisted).toBe(false);
  });

  it("undo-all: all payloads carry revert flag, not accept", () => {
    const files: FileChange[] = [
      { filePath: "src/a.ts" },
      { filePath: "src/b.ts" },
    ];

    const payloads = buildUndoAllPayloads(files);

    payloads.forEach((p) => {
      expect((p as any).accept).toBeUndefined();
      expect(p.revert).toBe(true);
    });
  });

  it("keep-all: all payloads carry accept flag, not revert", () => {
    const files: FileChange[] = [
      { filePath: "src/a.ts", newContent: "a" },
      { filePath: "src/b.ts", newContent: "b" },
    ];

    const payloads = buildKeepAllPayloads(files);

    payloads.forEach((p) => {
      expect((p as any).revert).toBeUndefined();
      expect(p.accept).toBe(true);
    });
  });
});
