import { hasUriScheme, toFileUri } from "../src/library/monacoFileUri";
import { workspaceFilePath } from "../src/extensions/workspaceUri";

describe("toFileUri", () => {
  it("converts a raw absolute path into a canonical file URI", () => {
    expect(toFileUri("/projects/iris/src/main.ts")).toBe("file:///projects/iris/src/main.ts");
  });

  it("percent-encodes unsafe characters", () => {
    expect(toFileUri("/projects/iris/a file.ts")).toBe("file:///projects/iris/a%20file.ts");
  });

  it("encodes URI delimiters in file names without changing the file path", () => {
    for (const [path, expectedUri] of [
      ["/projects/iris/a#b.ts", "file:///projects/iris/a%23b.ts"],
      ["/projects/iris/a?b.ts", "file:///projects/iris/a%3Fb.ts"],
      ["/projects/iris/a#b?c%20.ts", "file:///projects/iris/a%23b%3Fc%2520.ts"],
    ]) {
      const uri = toFileUri(path);
      expect(uri).toBe(expectedUri);
      expect(new URL(uri).hash).toBe("");
      expect(new URL(uri).search).toBe("");
      expect(workspaceFilePath(uri, "/projects/iris")).toBe(path);
    }
  });

  it("normalizes Windows-style backslashes and adds a leading slash for drive letters", () => {
    expect(toFileUri("C:\\Users\\me\\file.ts")).toBe("file:///C:/Users/me/file.ts");
  });

  it("preserves the server authority of UNC file paths", () => {
    const path = "\\\\server\\share\\folder\\a#b.ts";
    expect(toFileUri(path)).toBe("file://server/share/folder/a%23b.ts");
    expect(workspaceFilePath(toFileUri(path), "\\\\server\\share"))
      .toBe(path);
  });

  it("leaves values that already carry a URI scheme untouched", () => {
    expect(toFileUri("untitled://editor")).toBe("untitled://editor");
    expect(toFileUri("diff-file:///projects/iris/a.ts")).toBe("diff-file:///projects/iris/a.ts");
  });

  it("round-trips through workspaceFilePath back to the original path", () => {
    const path = "/projects/iris/src/main.ts";
    expect(workspaceFilePath(toFileUri(path), "/projects/iris")).toBe(path);
  });
});

describe("hasUriScheme", () => {
  it("does not mistake a Windows drive letter for a scheme", () => {
    expect(hasUriScheme("C:\\Users\\me\\file.ts")).toBe(false);
  });

  it("recognizes schemes followed by '://'", () => {
    expect(hasUriScheme("file:///a")).toBe(true);
    expect(hasUriScheme("untitled://editor")).toBe(true);
  });
});
