import {
  normalizeToolName,
  toToolTimelinePresentation,
} from "../src/containers/chat/toolProgress";

describe("toolProgress timeline presentation", () => {
  it("maps known tool names to expected kind and label", () => {
    expect(toToolTimelinePresentation("read_file")).toEqual({
      kind: "read",
      label: "Read",
    });

    expect(toToolTimelinePresentation("mastra_workspace_write_file")).toEqual({
      kind: "create",
      label: "Created",
    });

    expect(toToolTimelinePresentation("listDirectory")).toEqual({
      kind: "read",
      label: "Listed",
    });

    expect(toToolTimelinePresentation("createDirectory")).toEqual({
      kind: "create",
      label: "Created",
    });

    expect(toToolTimelinePresentation("mastra_workspace_delete")).toEqual({
      kind: "delete",
      label: "Deleted",
    });

    expect(toToolTimelinePresentation("executeCommand")).toEqual({
      kind: "command",
      label: "Ran",
    });

    expect(toToolTimelinePresentation("applyDiff")).toEqual({
      kind: "diff",
      label: "Applied diff",
    });
  });

  it("normalizes and maps aliases consistently", () => {
    expect(toToolTimelinePresentation("grepSearch")).toEqual({
      kind: "search",
      label: "Searched",
    });

    expect(toToolTimelinePresentation("mastra_workspace_grep")).toEqual({
      kind: "search",
      label: "Searched",
    });

    expect(toToolTimelinePresentation("run_in_terminal")).toEqual({
      kind: "command",
      label: "Ran",
    });
  });

  it("falls back to readable labels for unknown tools", () => {
    expect(toToolTimelinePresentation("fetchWorkspaceContext")).toEqual({
      kind: "tool",
      label: "Fetch Workspace Context",
    });

    expect(toToolTimelinePresentation("custom_tool_runner")).toEqual({
      kind: "tool",
      label: "Custom tool runner",
    });
  });

  it("handles invalid tool names through normalizeToolName fallback", () => {
    const normalized = normalizeToolName(undefined);
    expect(normalized).toBe("unknown");

    expect(toToolTimelinePresentation(undefined)).toEqual({
      kind: "tool",
      label: "Unknown",
    });
  });
});
