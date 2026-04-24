import assert from "node:assert/strict";
import { describe, it } from "node:test";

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

    assert.equal(result.success, true);
    assert.equal(result.mode, "write");
    assert.equal(writeCalls, 1);
    assert.equal(deleteCalls, 0);
    assert.equal(fallbackCalls, 0);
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

    assert.equal(result.success, true);
    assert.equal(result.mode, "write");
    assert.equal(fallbackCalls, 1);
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

    assert.equal(result.success, false);
    assert.equal(result.mode, "write");
    assert.match(result.message || "", /server down|no server access/i);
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

    assert.equal(result.success, true);
    assert.equal(result.mode, "delete");
    assert.equal(deleteCalls, 1);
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

    assert.equal(result.success, false);
    assert.equal(result.mode, "delete");
    assert.match(result.message || "", /delete failed/i);
  });
});
