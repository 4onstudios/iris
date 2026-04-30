import { getFileOpenErrorMessage } from "../src/library/fileOpenErrors";

describe("getFileOpenErrorMessage", () => {
  it("returns scope guidance for Tauri scope errors", () => {
    const message = getFileOpenErrorMessage(
      new Error("path not allowed on the configured scope: /Users/me/project/.gitignore"),
      ".gitignore",
    );

    expect(message).toContain("Cannot open .gitignore");
    expect(message).toContain("outside the app's allowed file scope");
  });

  it("returns restore guidance for handle errors", () => {
    const message = getFileOpenErrorMessage(
      new Error("file handle not found"),
      "config.json",
    );

    expect(message).toContain("File not accessible: config.json");
    expect(message).toContain("reopen the folder");
  });

  it("returns restore guidance for not found errors", () => {
    const message = getFileOpenErrorMessage(
      new Error("not found"),
      "README.md",
    );

    expect(message).toContain("File not accessible: README.md");
  });

  it("returns generic error for unknown errors", () => {
    const message = getFileOpenErrorMessage(
      new Error("permission denied"),
      "README.md",
    );

    expect(message).toBe("Error: permission denied");
  });

  it("handles non-Error values", () => {
    const message = getFileOpenErrorMessage("custom-failure", "README.md");
    expect(message).toBe("Error: custom-failure");
  });
});
