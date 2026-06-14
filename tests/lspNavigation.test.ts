import { describe, expect, it, jest, beforeEach, afterEach } from "@jest/globals";

import { openDefinitionLocation } from "../src/library/lsp/navigation";

describe("openDefinitionLocation", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it("opens a different file and scrolls to the target line", () => {
    const emit = jest.fn();

    openDefinitionLocation("src/example.ts", "src/other.ts", 10, emit as any);

    expect(emit).toHaveBeenCalledWith(
      "ui:file:open_by_path",
      expect.objectContaining({ path: "src/other.ts" }),
    );

    jest.advanceTimersByTime(250);

    expect(emit).toHaveBeenCalledWith(
      "editor:scroll_to_line",
      expect.objectContaining({ line: 10, file: "src/other.ts" }),
    );
  });

  it("only scrolls when the target file is already open", () => {
    const emit = jest.fn();

    openDefinitionLocation("src/example.ts", "src/example.ts", 4, emit as any);

    expect(emit).not.toHaveBeenCalledWith(
      "ui:file:open_by_path",
      expect.anything(),
    );

    jest.advanceTimersByTime(250);

    expect(emit).toHaveBeenCalledWith(
      "editor:scroll_to_line",
      expect.objectContaining({ line: 4, file: "src/example.ts" }),
    );
  });
});