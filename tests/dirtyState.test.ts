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
});
