import fs from "fs/promises";
import os from "os";
import path from "path";
import { readFile as readFileToolExecute } from "../src/agent/tools/readFile";
import { searchFiles as searchFilesToolExecute } from "../src/agent/tools/searchFiles";

describe("agent file tool terminal fallback", () => {
  let tempRoot: string;
  let originalCwd: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-file-tools-"));
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it("finds hidden files with searchFiles pattern lookup", async () => {
    const nestedDir = path.join(tempRoot, "config");
    const dotEnvPath = path.join(nestedDir, ".env");

    await fs.mkdir(nestedDir, { recursive: true });
    await fs.writeFile(dotEnvPath, "API_KEY=test\n", "utf8");

    const result = await searchFilesToolExecute({
      pattern: ".env",
      cwd: tempRoot,
    });

    expect(result.success).toBe(true);
    if (!result.success || !("files" in result)) {
      throw new Error("Expected successful search result with files");
    }

    expect(result.files.some((file) => file.path === dotEnvPath)).toBe(true);
    expect(result.resolvedBy).toBe("glob");
  });

  it("recovers missing direct file path via terminal find fallback", async () => {
    const nestedDir = path.join(tempRoot, "apps", "web");
    const dotEnvPath = path.join(nestedDir, ".env");

    await fs.mkdir(nestedDir, { recursive: true });
    await fs.writeFile(dotEnvPath, "DATABASE_URL=sqlite://tmp\n", "utf8");

    const result = await searchFilesToolExecute({
      filePath: ".env",
      cwd: tempRoot,
    });

    expect(result.success).toBe(true);
    if (!result.success || !("filePath" in result) || !("content" in result)) {
      throw new Error("Expected successful file read result");
    }

    expect(result.filePath).toBe(dotEnvPath);
    expect(result.content).toContain("DATABASE_URL=");
    expect(["repo_map", "terminal_find"]).toContain(result.resolvedBy);
  });

  it("readFile recovers missing direct file path via terminal find fallback", async () => {
    const nestedDir = path.join(tempRoot, "services", "api");
    const envPath = path.join(nestedDir, ".env");

    await fs.mkdir(nestedDir, { recursive: true });
    await fs.writeFile(envPath, "PORT=3000\n", "utf8");

    process.chdir(tempRoot);

    const result = await readFileToolExecute({
      filePath: ".env",
      parseWithKnowledgeGraph: false,
    });

    expect(result.success).toBe(true);
    if (!result.success || !("filePath" in result) || !("content" in result)) {
      throw new Error("Expected successful readFile result");
    }

    const expectedPath = await fs.realpath(envPath);
    const actualPath = await fs.realpath(result.filePath);

    expect(actualPath).toBe(expectedPath);
    expect(result.content).toContain("PORT=3000");
    expect(["repo_map", "terminal_find"]).toContain(result.resolvedBy);
  });

  it("supports readFile line ranges with default line numbers", async () => {
    const targetPath = path.join(tempRoot, "slice.txt");
    await fs.writeFile(targetPath, "line one\nline two\nline three\nline four\n", "utf8");

    process.chdir(tempRoot);

    const result = await readFileToolExecute({
      filePath: "slice.txt",
      parseWithKnowledgeGraph: false,
      startLine: 2,
      endLine: 3,
    });

    expect(result.success).toBe(true);
    if (!result.success || !("content" in result)) {
      throw new Error("Expected successful range read result");
    }

    expect(result.content).toBe("2:line two\n3:line three");
    expect(result.startLine).toBe(2);
    expect(result.endLine).toBe(3);
    expect(result.totalLines).toBe(5);
  });

  it("requires both startLine and endLine for readFile", async () => {
    const targetPath = path.join(tempRoot, "slice.txt");
    await fs.writeFile(targetPath, "line one\nline two\n", "utf8");

    process.chdir(tempRoot);

    const result = await readFileToolExecute({
      filePath: "slice.txt",
      parseWithKnowledgeGraph: false,
      startLine: 1,
    });

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error("Expected a validation error when endLine is missing");
    }

    expect(result.error).toContain("must be provided together");
  });

  it("blocks readFile traversal outside workspace root", async () => {
    const outsidePath = path.join(path.dirname(tempRoot), "outside-read.txt");
    await fs.writeFile(outsidePath, "outside\n", "utf8");

    process.chdir(tempRoot);

    const result = await readFileToolExecute({
      filePath: "../outside-read.txt",
      parseWithKnowledgeGraph: false,
    });

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error("Expected security error for traversal path");
    }

    expect(result.error).toContain("Security error");
  });

  it("blocks searchFiles traversal outside workspace root", async () => {
    const outsidePath = path.join(path.dirname(tempRoot), "outside-search.txt");
    await fs.writeFile(outsidePath, "outside\n", "utf8");

    const result = await searchFilesToolExecute({
      filePath: "../outside-search.txt",
      cwd: tempRoot,
    });

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error("Expected security error for traversal path");
    }

    expect(result.error).toContain("Security error");
  });

  it("recovers searchFiles absolute external path to matching workspace file", async () => {
    const nestedDir = path.join(tempRoot, "web", "webhooks");
    const localEventsPath = path.join(nestedDir, "events.py");

    await fs.mkdir(nestedDir, { recursive: true });
    await fs.writeFile(localEventsPath, "def handler():\n    return 'ok'\n", "utf8");

    const result = await searchFilesToolExecute({
      filePath: "/Users/uka.osim/renkap-repo/RenKap/web/webhooks/events.py",
      cwd: tempRoot,
    });

    expect(result.success).toBe(true);
    if (!result.success || !("filePath" in result) || !("content" in result)) {
      throw new Error("Expected successful file read result");
    }

    expect(result.filePath).toBe(localEventsPath);
    expect(result.content).toContain("def handler()");
    expect(["repo_map", "terminal_find"]).toContain(result.resolvedBy);
  });

  it("recovers readFile absolute external path to matching workspace file", async () => {
    const nestedDir = path.join(tempRoot, "web", "webhooks");
    const localEventsPath = path.join(nestedDir, "events.py");

    await fs.mkdir(nestedDir, { recursive: true });
    await fs.writeFile(localEventsPath, "def receiver():\n    return 'ok'\n", "utf8");

    process.chdir(tempRoot);

    const result = await readFileToolExecute({
      filePath: "/Users/uka.osim/renkap-repo/RenKap/web/webhooks/events.py",
      parseWithKnowledgeGraph: false,
    });

    expect(result.success).toBe(true);
    if (!result.success || !("filePath" in result) || !("content" in result)) {
      throw new Error("Expected successful readFile result");
    }

    const expectedPath = await fs.realpath(localEventsPath);
    const actualPath = await fs.realpath(result.filePath);

    expect(actualPath).toBe(expectedPath);
    expect(result.content).toContain("def receiver()");
    expect(["repo_map", "terminal_find"]).toContain(result.resolvedBy);
  });

  it("treats leading slash glob as root-anchored", async () => {
    await fs.writeFile(path.join(tempRoot, "root.txt"), "root\n", "utf8");
    await fs.mkdir(path.join(tempRoot, "nested"), { recursive: true });
    await fs.writeFile(path.join(tempRoot, "nested", "root.txt"), "nested\n", "utf8");

    const result = await searchFilesToolExecute({
      pattern: "/root.txt",
      cwd: tempRoot,
    });

    expect(result.success).toBe(true);
    if (!result.success || !("files" in result)) {
      throw new Error("Expected successful pattern result");
    }

    const relativePaths = result.files.map((file) => file.relativePath).sort();
    expect(relativePaths).toEqual(["root.txt"]);
  });

  it("matches root file for double-star prefixed pattern", async () => {
    await fs.writeFile(path.join(tempRoot, "foo.bat"), "@echo off\n", "utf8");

    const result = await searchFilesToolExecute({
      pattern: "**/foo.bat",
      cwd: tempRoot,
    });

    expect(result.success).toBe(true);
    if (!result.success || !("files" in result)) {
      throw new Error("Expected successful pattern result");
    }

    const basenames = result.files.map((file) => path.basename(file.path));
    expect(basenames).toContain("foo.bat");
  });
});
