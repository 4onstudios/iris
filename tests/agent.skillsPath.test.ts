import path from "path";
import { getSkillsDir as getApiSkillsDir } from "../api/core/agent/index";
import { getSkillsDir as getSrcSkillsDir } from "../src/agent/index";

describe("agent skills path", () => {
  it("resolves the canonical backend skills directory from both entrypoints", () => {
    const expected = path.join(process.cwd(), "api", "core", "skills");

    expect(getApiSkillsDir()).toBe(expected);
    expect(getSrcSkillsDir()).toBe(expected);
  });
});