/**
 * @jest-environment jsdom
 */

import { getNextActiveDiffHunkId } from "../src/library/diffSession";

describe("getNextActiveDiffHunkId", () => {
  it("advances to the next unresolved hunk after resolving the current one", () => {
    const originalSession: any = {
      hunks: [{ id: "h1" }, { id: "h2" }, { id: "h3" }],
    };
    const nextSession: any = {
      hunks: [{ id: "h1-next" }, { id: "h3-next" }],
    };

    expect(getNextActiveDiffHunkId(originalSession, "h2", nextSession)).toBe("h3-next");
  });

  it("falls back to the first hunk when the resolved hunk cannot be found", () => {
    const originalSession: any = {
      hunks: [{ id: "h1" }, { id: "h2" }],
    };
    const nextSession: any = {
      hunks: [{ id: "h1-next" }],
    };

    expect(getNextActiveDiffHunkId(originalSession, "missing", nextSession)).toBe("h1-next");
  });

  it("falls back to the previous hunk when resolving the last change", () => {
    const originalSession: any = {
      hunks: [
        { id: "h1", modifiedRangeStart: 10, newStart: 10, oldStart: 10 },
        { id: "h2", modifiedRangeStart: 20, newStart: 20, oldStart: 20 },
        { id: "h3", modifiedRangeStart: 30, newStart: 30, oldStart: 30 },
      ],
    };
    const nextSession: any = {
      hunks: [
        { id: "h1-next", modifiedRangeStart: 10, newStart: 10, oldStart: 10 },
        { id: "h2-next", modifiedRangeStart: 20, newStart: 20, oldStart: 20 },
      ],
    };

    expect(getNextActiveDiffHunkId(originalSession, "h3", nextSession)).toBe("h2-next");
  });
});