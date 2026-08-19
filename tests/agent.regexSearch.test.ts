import fs from "fs/promises";
import os from "os";
import path from "path";
import { regexSearch } from "../api/core/agent/tools/regexSearch";

describe("regexSearch invalid regex fallback", () => {
  let tempRoot: string;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-regex-search-"));
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it("falls back to literal search when pattern is not valid regex", async () => {
    await fs.writeFile(path.join(tempRoot, "code.py"), "def hello(world):\n    pass\n", "utf8");

    const result = await regexSearch({
      pattern: "hello(",
      filePattern: "**/*.py",
      cwd: tempRoot,
    });

    expect(result.success).toBe(true);
    if (!result.success) {
      throw new Error("Expected successful literal fallback search");
    }

    expect(result.totalMatches).toBe(1);
    expect(result.results[0]?.line).toContain("hello(");
    expect(result.note).toContain("literal text");
  });

  it("does not include note for valid regex", async () => {
    await fs.writeFile(path.join(tempRoot, "code.ts"), "const count = 1;\n", "utf8");

    const result = await regexSearch({
      pattern: "count\\s*=\\s*1",
      filePattern: "**/*.ts",
      cwd: tempRoot,
    });

    expect(result.success).toBe(true);
    if (!result.success) {
      throw new Error("Expected successful regex search");
    }

    expect(result.totalMatches).toBe(1);
    expect(result.note).toBeUndefined();
  });
});
