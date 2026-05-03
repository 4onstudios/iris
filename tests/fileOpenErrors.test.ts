import {
  getFileOpenErrorMessage,
  getWorkspaceBoundaryErrorMessage,
  getWorkspaceSelectionErrorMessage,
} from "../src/library/fileOpenErrors";

describe("getFileOpenErrorMessage", () => {
  it("returns scope guidance for Tauri scope errors", () => {
    const message = getFileOpenErrorMessage(
      new Error("path not allowed on the configured scope: /Users/me/project/.gitignore"),
      ".gitignore",
    );

    expect(message).toBe(getWorkspaceBoundaryErrorMessage(".gitignore"));
  });

  it("returns scope guidance for Tauri scope errors with different casing", () => {
    const message = getFileOpenErrorMessage(
      new Error("Path Not Allowed On The Configured Scope: /Users/me/project/.gitignore"),
      ".gitignore",
    );

    expect(message).toBe(getWorkspaceBoundaryErrorMessage(".gitignore"));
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

  it("handles plain objects with a message field", () => {
    const message = getFileOpenErrorMessage(
      { message: "permission denied" },
      "README.md",
    );

    expect(message).toBe("Error: permission denied");
  });

  it("returns workspace boundary guidance", () => {
    expect(getWorkspaceBoundaryErrorMessage("README.md")).toContain(
      "outside the selected workspace folder",
    );
  });

  it("returns workspace selection guidance", () => {
    expect(getWorkspaceSelectionErrorMessage()).toContain(
      "inside your home directory",
    );
  });
});
