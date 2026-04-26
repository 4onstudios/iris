import {
  applyUndoCloseDiffCompletion,
  createUndoCloseDiffPayload,
} from "../src/library/closeDiffTabUndo";

describe("closeDiffTabUndo callback contract", () => {
  it("creates CLOSE_DIFF_TAB payload with revert semantics", () => {
    const onComplete = jest.fn();
    const payload = createUndoCloseDiffPayload(
      {
        filePath: "src/routes/App.tsx",
        oldContent: "old-content",
        fileExisted: true,
      },
      onComplete,
    );

    expect(payload.filePath).toBe("src/routes/App.tsx");
    expect(payload.revert).toBe(true);
    expect(payload.oldContent).toBe("old-content");
    expect(payload.fileExisted).toBe(true);
    expect(typeof payload.onComplete).toBe("function");
  });

  it("keeps pending changes when onComplete reports failure", () => {
    const changes = [
      { filePath: "src/a.ts", oldContent: "a" },
      { filePath: "src/b.ts", oldContent: "b" },
    ];

    const result = applyUndoCloseDiffCompletion(changes, "src/a.ts", {
      success: false,
      filePath: "src/a.ts",
      reason: "persist-failed",
    });

    expect(result.nextChanges).toEqual(changes);
    expect(result.allUndone).toBe(false);
  });

  it("removes only target file when onComplete reports success", () => {
    const changes = [
      { filePath: "src/a.ts", oldContent: "a" },
      { filePath: "src/b.ts", oldContent: "b" },
    ];

    const result = applyUndoCloseDiffCompletion(changes, "src/a.ts", {
      success: true,
      filePath: "src/a.ts",
    });

    expect(result.nextChanges).toEqual([
      { filePath: "src/b.ts", oldContent: "b" },
    ]);
    expect(result.allUndone).toBe(false);
  });

  it("marks allUndone when last pending change succeeds", () => {
    const changes = [{ filePath: "src/a.ts", oldContent: "a" }];

    const result = applyUndoCloseDiffCompletion(changes, "src/a.ts", {
      success: true,
      filePath: "src/a.ts",
    });

    expect(result.nextChanges).toEqual([]);
    expect(result.allUndone).toBe(true);
  });
});
