import { getSourceDisplayPath } from "../src/library/sourceControlPath";

describe("getSourceDisplayPath", () => {
  it("preserves first folder character when repo root has trailing slash", () => {
    const filePath = "/workspace/renkap-repo/RenKap/umami/LoginForm.tsx";
    const rootWithTrailingSlash = "/workspace/renkap-repo/RenKap/";

    expect(getSourceDisplayPath(filePath, rootWithTrailingSlash)).toBe(
      "umami/LoginForm.tsx",
    );
  });

  it("returns unchanged path when file is outside repo root", () => {
    const filePath = "/tmp/other/LoginForm.tsx";
    const root = "/workspace/renkap-repo/RenKap";

    expect(getSourceDisplayPath(filePath, root)).toBe(filePath);
  });

  it("normalizes windows separators", () => {
    const filePath = "C:\\work\\repo\\src\\main.ts";
    const root = "C:\\work\\repo\\";

    expect(getSourceDisplayPath(filePath, root)).toBe("src/main.ts");
  });
});
