import { persistUndoToDisk } from "../src/routes/undoPersistence";

describe("persistUndoToDisk", () => {
  it("writes existing file through server first", async () => {
    let writeCalls = 0;
    let deleteCalls = 0;
    let fallbackCalls = 0;

    const result = await persistUndoToDisk({
      filePath: "src/routes/App.tsx",
      oldContent: "old-content",
      fileExisted: true,
      workspaceRoot: "/tmp/project",
      fileHandle: { id: "handle" },
      writeFileViaServer: async () => {
        writeCalls += 1;
        return { success: true };
      },
      deleteFileViaServer: async () => {
        deleteCalls += 1;
        return { success: true };
      },
      saveFileWithFeedback: async () => {
        fallbackCalls += 1;
        return { success: true, message: "ok" };
      },
    });

    expect(result.success).toBe(true);
    expect(result.mode).toBe("write");
    expect(writeCalls).toBe(1);
    expect(deleteCalls).toBe(0);
    expect(fallbackCalls).toBe(0);
  });

  it("falls back to file handle write when server write fails", async () => {
    let fallbackCalls = 0;

    const result = await persistUndoToDisk({
      filePath: "src/routes/App.tsx",
      oldContent: "old-content",
      fileExisted: true,
      workspaceRoot: "/tmp/project",
      fileHandle: { id: "handle" },
      writeFileViaServer: async () => ({ success: false, message: "server down" }),
      deleteFileViaServer: async () => ({ success: true }),
      saveFileWithFeedback: async () => {
        fallbackCalls += 1;
        return { success: true, message: "fallback ok" };
      },
    });

    expect(result.success).toBe(true);
    expect(result.mode).toBe("write");
    expect(fallbackCalls).toBe(1);
  });

  it("fails existing-file revert when server fails and no file handle exists", async () => {
    const result = await persistUndoToDisk({
      filePath: "src/routes/App.tsx",
      oldContent: "old-content",
      fileExisted: true,
      workspaceRoot: "/tmp/project",
      writeFileViaServer: async () => ({ success: false, message: "server down" }),
      deleteFileViaServer: async () => ({ success: true }),
      saveFileWithFeedback: async () => ({ success: true, message: "unused" }),
    });

    expect(result.success).toBe(false);
    expect(result.mode).toBe("write");
    expect(result.message || "").toMatch(/server down|no server access/i);
  });

  it("deletes newly created file during undo", async () => {
    let deleteCalls = 0;

    const result = await persistUndoToDisk({
      filePath: "src/new-file.ts",
      oldContent: "",
      fileExisted: false,
      workspaceRoot: "/tmp/project",
      writeFileViaServer: async () => ({ success: true }),
      deleteFileViaServer: async () => {
        deleteCalls += 1;
        return { success: true };
      },
      saveFileWithFeedback: async () => ({ success: true, message: "unused" }),
    });

    expect(result.success).toBe(true);
    expect(result.mode).toBe("delete");
    expect(deleteCalls).toBe(1);
  });

  it("surfaces delete failure for newly created file undo", async () => {
    const result = await persistUndoToDisk({
      filePath: "src/new-file.ts",
      oldContent: "",
      fileExisted: false,
      workspaceRoot: "/tmp/project",
      writeFileViaServer: async () => ({ success: true }),
      deleteFileViaServer: async () => ({ success: false, message: "delete failed" }),
      saveFileWithFeedback: async () => ({ success: true, message: "unused" }),
    });

    expect(result.success).toBe(false);
    expect(result.mode).toBe("delete");
    expect(result.message || "").toMatch(/delete failed/i);
  });
});
