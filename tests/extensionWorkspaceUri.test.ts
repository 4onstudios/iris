import { workspaceFilePath } from "../src/extensions/workspaceUri";

describe("extension workspace URI boundary", () => {
  it("accepts a file inside the open workspace", () => {
    expect(workspaceFilePath("file:///projects/iris/src/main.ts", "/projects/iris"))
      .toBe("/projects/iris/src/main.ts");
  });

  it("accepts a UNC file URI only inside the matching UNC workspace", () => {
    expect(workspaceFilePath("file://server/share/src/main.ts", "\\\\server\\share"))
      .toBe("\\\\server\\share\\src\\main.ts");
    expect(workspaceFilePath("file://SERVER/Share/src/main.ts", "\\\\Server\\SHARE"))
      .toBe("\\\\server\\Share\\src\\main.ts");
    expect(() => workspaceFilePath("file://other/share/src/main.ts", "\\\\server\\share")).toThrow();
    expect(() => workspaceFilePath("file://server/share-other/src/main.ts", "\\\\server\\share")).toThrow();
    expect(() => workspaceFilePath("file:///server/share/src/main.ts", "\\\\server\\share")).toThrow();
  });

  it("accepts Monaco's lowercased drive URI under a Windows workspace", () => {
    expect(workspaceFilePath("file:///c%3A/Users/me/a%3A%40.ts", "C:\\Users\\me"))
      .toBe("c:/Users/me/a:@.ts");
    expect(() => workspaceFilePath("file:///d%3A/Users/me/a.ts", "C:\\Users\\me")).toThrow();
  });

  it("rejects sibling paths, traversal, and non-file resources", () => {
    expect(() => workspaceFilePath("file:///projects/iris-other/config", "/projects/iris")).toThrow();
    expect(() => workspaceFilePath("file:///projects/iris/../secret", "/projects/iris")).toThrow();
    expect(() => workspaceFilePath("https://example.com/code", "/projects/iris")).toThrow();
  });
});
