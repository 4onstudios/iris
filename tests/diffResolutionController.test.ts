import { resolveCloseDiffTabNavigation } from "../src/library/diffResolutionController";

type Tab = { path: string };

describe("diffResolutionController", () => {
  const unresolved = new Set<string>();
  const isUnresolved = (tab: Tab) => unresolved.has(tab.path);

  beforeEach(() => {
    unresolved.clear();
  });

  it("moves to next unresolved diff tab after closing active diff", () => {
    const tabs: Tab[] = [
      { path: "diff://a.ts" },
      { path: "diff://b.ts" },
      { path: "c.ts" },
    ];
    unresolved.add("diff://b.ts");

    const result = resolveCloseDiffTabNavigation({
      tabs,
      diffPath: "diff://a.ts",
      activeTab: "diff://a.ts",
      filePath: "a.ts",
      isNewFileRevert: false,
      isUnresolvedDiffTab: isUnresolved,
    });

    expect(result.nextTabs.map((tab) => tab.path)).toEqual(["diff://b.ts", "c.ts"]);
    expect(result.nextActivePath).toBe("diff://b.ts");
    expect(result.resolutionKind).toBe("next-unresolved-diff");
  });

  it("wraps around to earlier unresolved diff tab", () => {
    const tabs: Tab[] = [
      { path: "diff://a.ts" },
      { path: "b.ts" },
      { path: "diff://c.ts" },
    ];
    unresolved.add("diff://a.ts");

    const result = resolveCloseDiffTabNavigation({
      tabs,
      diffPath: "diff://c.ts",
      activeTab: "diff://c.ts",
      filePath: "c.ts",
      isNewFileRevert: true,
      isUnresolvedDiffTab: isUnresolved,
    });

    expect(result.nextActivePath).toBe("diff://a.ts");
    expect(result.resolutionKind).toBe("next-unresolved-diff");
  });

  it("falls back to source file when no unresolved diff and not new-file revert", () => {
    const tabs: Tab[] = [{ path: "diff://a.ts" }, { path: "b.ts" }];

    const result = resolveCloseDiffTabNavigation({
      tabs,
      diffPath: "diff://a.ts",
      activeTab: "diff://a.ts",
      filePath: "a.ts",
      isNewFileRevert: false,
      isUnresolvedDiffTab: isUnresolved,
    });

    expect(result.nextActivePath).toBe("a.ts");
    expect(result.resolutionKind).toBe("source-file");
  });

  it("prefers source file when explicitly requested", () => {
    const tabs: Tab[] = [
      { path: "diff://a.ts" },
      { path: "diff://b.ts" },
      { path: "c.ts" },
    ];
    unresolved.add("diff://b.ts");

    const result = resolveCloseDiffTabNavigation({
      tabs,
      diffPath: "diff://a.ts",
      activeTab: "diff://a.ts",
      filePath: "a.ts",
      isNewFileRevert: false,
      preferSourceFile: true,
      isUnresolvedDiffTab: isUnresolved,
    });

    expect(result.nextTabs.map((tab) => tab.path)).toEqual(["diff://b.ts", "c.ts"]);
    expect(result.nextActivePath).toBe("a.ts");
    expect(result.resolutionKind).toBe("source-file");
  });

  it("falls back to last tab for new-file revert", () => {
    const tabs: Tab[] = [{ path: "diff://a.ts" }, { path: "x.ts" }, { path: "y.ts" }];

    const result = resolveCloseDiffTabNavigation({
      tabs,
      diffPath: "diff://a.ts",
      activeTab: "diff://a.ts",
      filePath: "a.ts",
      isNewFileRevert: true,
      isUnresolvedDiffTab: isUnresolved,
    });

    expect(result.nextActivePath).toBe("y.ts");
    expect(result.resolutionKind).toBe("fallback-tab");
  });
});
