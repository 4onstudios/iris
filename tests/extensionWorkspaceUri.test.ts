import { workspaceFilePath } from "../src/extensions/workspaceUri";

describe("extension workspace URI boundary", () => {
  it("accepts a file inside the open workspace", () => {
    expect(workspaceFilePath("file:///projects/iris/src/main.ts", "/projects/iris"))
      .toBe("/projects/iris/src/main.ts");
  });

  it("rejects sibling paths, traversal, and non-file resources", () => {
    expect(() => workspaceFilePath("file:///projects/iris-other/config", "/projects/iris")).toThrow();
    expect(() => workspaceFilePath("file:///projects/iris/../secret", "/projects/iris")).toThrow();
    expect(() => workspaceFilePath("https://example.com/code", "/projects/iris")).toThrow();
  });
});
