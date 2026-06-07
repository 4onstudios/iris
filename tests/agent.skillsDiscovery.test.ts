import fs from "fs/promises";
import os from "os";
import path from "path";
import { loadSkillsFromDirectories } from "../src/agent/utils/skillsDiscovery";

describe("agent skill discovery", () => {
  let tempRoot: string;
  let lowPriorityDir: string;
  let highPriorityDir: string;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "iris-skills-"));
    lowPriorityDir = path.join(tempRoot, "built-in");
    highPriorityDir = path.join(tempRoot, "project");

    await fs.mkdir(path.join(lowPriorityDir, "shared"), { recursive: true });
    await fs.mkdir(path.join(lowPriorityDir, "read-only"), { recursive: true });
    await fs.mkdir(path.join(highPriorityDir, "shared"), { recursive: true });
    await fs.mkdir(path.join(highPriorityDir, "project-only"), { recursive: true });

    await fs.writeFile(
      path.join(lowPriorityDir, "shared", "SKILL.md"),
      ["name: shared", "description: low priority variant", ""].join("\n"),
      "utf8",
    );
    await fs.writeFile(
      path.join(lowPriorityDir, "read-only", "SKILL.md"),
      ["name: read-only", "description: only in low priority", ""].join("\n"),
      "utf8",
    );
    await fs.writeFile(
      path.join(highPriorityDir, "shared", "SKILL.md"),
      ["name: shared", "description: high priority variant", ""].join("\n"),
      "utf8",
    );
    await fs.writeFile(
      path.join(highPriorityDir, "project-only", "SKILL.md"),
      ["name: project-only", "description: only in high priority", ""].join("\n"),
      "utf8",
    );

  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it("merges skills from all directories", async () => {
    const skills = await loadSkillsFromDirectories([lowPriorityDir, highPriorityDir]);

    expect(skills.map((skill) => skill.name)).toEqual([
      "project-only",
      "read-only",
      "shared",
    ]);
  });

  it("uses later directories as higher precedence for duplicate names", async () => {
    const skills = await loadSkillsFromDirectories([lowPriorityDir, highPriorityDir]);
    const shared = skills.find((skill) => skill.name === "shared");

    expect(shared).toBeDefined();
    expect(shared?.description).toBe("high priority variant");
  });

  it("falls back to directory name when frontmatter is missing", async () => {
    await fs.mkdir(path.join(highPriorityDir, "fallback-name"), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(highPriorityDir, "fallback-name", "SKILL.md"),
      "description: no explicit name\n",
      "utf8",
    );

    const skills = await loadSkillsFromDirectories([lowPriorityDir, highPriorityDir]);
    expect(skills.some((skill) => skill.name === "fallback-name")).toBe(true);
  });
});
