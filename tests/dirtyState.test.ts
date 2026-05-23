import { updateDirtyByPathForContent } from "../src/library/utilities";

describe("updateDirtyByPathForContent", () => {
  it("does not mark a file dirty when there is no original baseline", () => {
    const prevDirtyByPath = { "/repo/edited.ts": true };

    const next = updateDirtyByPathForContent(
      prevDirtyByPath,
      "/repo/new-file.ts",
      "const a = 1;",
      {},
    );

    expect(next).toBe(prevDirtyByPath);
    expect(next["/repo/new-file.ts"]).toBeUndefined();
  });

  it("marks a file dirty when content diverges from baseline", () => {
    const next = updateDirtyByPathForContent(
      {},
      "/repo/file.ts",
      "const a = 2;",
      {
        "/repo/file.ts": { content: "const a = 1;" },
      },
    );

    expect(next["/repo/file.ts"]).toBe(true);
  });

  it("clears dirty state when content matches baseline", () => {
    const next = updateDirtyByPathForContent(
      { "/repo/file.ts": true },
      "/repo/file.ts",
      "const a = 1;",
      {
        "/repo/file.ts": { content: "const a = 1;" },
      },
    );

    expect(next["/repo/file.ts"]).toBeUndefined();
  });

  it("clears dirty when baseline is updated to the current content", () => {
    const filePath = "/repo/file.ts";
    const content = "accepted content";

    const next = updateDirtyByPathForContent(
      { [filePath]: true },
      filePath,
      content,
      {
        [filePath]: { content },
      },
    );

    expect(next[filePath]).toBeUndefined();
  });

  it("keeps dirty when baseline update still differs from current content", () => {
    const filePath = "/repo/file.ts";

    const next = updateDirtyByPathForContent(
      { [filePath]: true },
      filePath,
      "current content",
      {
        [filePath]: { content: "different baseline" },
      },
    );

    expect(next[filePath]).toBe(true);
  });
});
