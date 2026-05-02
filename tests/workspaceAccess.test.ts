import {
  isPathWithinHomeDirectory,
  isPathWithinRoot,
} from "../src/library/workspaceAccess";

describe("workspaceAccess", () => {
  describe("isPathWithinRoot", () => {
    it("allows files inside the workspace root", () => {
      expect(
        isPathWithinRoot(
          "/Users/me/project/src/index.ts",
          "/Users/me/project",
        ),
      ).toBe(true);
    });

    it("allows the workspace root itself", () => {
      expect(isPathWithinRoot("/Users/me/project", "/Users/me/project")).toBe(true);
    });

    it("blocks sibling paths", () => {
      expect(
        isPathWithinRoot(
          "/Users/me/project-other/src/index.ts",
          "/Users/me/project",
        ),
      ).toBe(false);
    });

    it("blocks parent traversal outside the workspace", () => {
      expect(
        isPathWithinRoot(
          "/Users/me/project/../../etc/passwd",
          "/Users/me/project",
        ),
      ).toBe(false);
    });

    it("normalizes duplicate separators", () => {
      expect(
        isPathWithinRoot(
          "/Users/me/project//nested///file.ts",
          "/Users/me/project",
        ),
      ).toBe(true);
    });

    it("handles root '/' as rootPath without double-slash prefix", () => {
      expect(isPathWithinRoot("/etc/passwd", "/")).toBe(true);
      expect(isPathWithinRoot("/Users/me/file.ts", "/")).toBe(true);
    });
  });

  describe("isPathWithinHomeDirectory", () => {
    it("allows paths inside the home directory", () => {
      expect(
        isPathWithinHomeDirectory(
          "/Users/me/work/project",
          "/Users/me",
        ),
      ).toBe(true);
    });

    it("blocks paths outside the home directory", () => {
      expect(
        isPathWithinHomeDirectory(
          "/Volumes/External/project",
          "/Users/me",
        ),
      ).toBe(false);
    });
  });
});