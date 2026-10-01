import { hasUriScheme, toFileUri } from "../src/library/monacoFileUri";
import { workspaceFilePath } from "../src/extensions/workspaceUri";

describe("toFileUri", () => {
  it("converts a raw absolute path into a canonical file URI", () => {
    expect(toFileUri("/projects/iris/src/main.ts")).toBe("file:///projects/iris/src/main.ts");
  });

  it("percent-encodes unsafe characters", () => {
    expect(toFileUri("/projects/iris/a file.ts")).toBe("file:///projects/iris/a%20file.ts");
  });

  it("normalizes Windows-style backslashes and adds a leading slash for drive letters", () => {
    expect(toFileUri("C:\\Users\\me\\file.ts")).toBe("file:///C:/Users/me/file.ts");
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
