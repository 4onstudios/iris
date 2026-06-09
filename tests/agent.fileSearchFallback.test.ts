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
});
