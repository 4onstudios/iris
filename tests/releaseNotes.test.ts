import {
  buildReleaseTagCandidates,
  buildReleaseNotesMarkdown,
  buildReleaseNotesTabPath,
  isSameReleaseVersion,
  isReleaseNotesTabPath,
  normalizeVersionTag,
  stripVersionPrefix,
} from "../src/library/releaseNotes";

describe("releaseNotes helpers", () => {
  it("normalizes app versions to v-prefixed tags", () => {
    expect(normalizeVersionTag("0.0.1")).toBe("v0.0.1");
    expect(normalizeVersionTag("v0.0.1")).toBe("v0.0.1");
  });

  it("matches versions regardless of v prefix", () => {
    expect(stripVersionPrefix("v1.2.3")).toBe("1.2.3");
    expect(isSameReleaseVersion("v1.2.3", "1.2.3")).toBe(true);
    expect(isSameReleaseVersion("1.2.3", "1.2.4")).toBe(false);
  });

  it("builds tag candidates for release lookup", () => {
    expect(buildReleaseTagCandidates("1.2.3")).toEqual(["1.2.3", "v1.2.3"]);
    expect(buildReleaseTagCandidates("v1.2.3")).toEqual(["v1.2.3", "1.2.3"]);
  });

  it("builds release tab paths with sanitized version tokens", () => {
    expect(buildReleaseNotesTabPath("v1.2.3")).toBe("release://v1.2.3.md");
    expect(buildReleaseNotesTabPath("v1/2/3")).toBe("release://v1-2-3.md");
  });

  it("detects release notes virtual tab paths", () => {
    expect(isReleaseNotesTabPath("release://v1.2.3.md")).toBe(true);
    expect(isReleaseNotesTabPath("/workspace/README.md")).toBe(false);
  });

  it("builds markdown with fallback values when release body is missing", () => {
    const markdown = buildReleaseNotesMarkdown(
      {
        tag_name: "v0.0.1",
        html_url: "https://github.com/osimuka/iris/releases/tag/v0.0.1",
      },
      "0.0.1",
    );

    expect(markdown).toContain("# Iris v0.0.1");
    expect(markdown).toContain("Show release notes after an update");
    expect(markdown).toContain("Welcome to the v0.0.1 release of Iris.");
    expect(markdown).toContain("No release notes were published for this version.");
  });
});
