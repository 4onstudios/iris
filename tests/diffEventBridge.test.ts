import {
  openDiffTab,
  setOpenDiffTabHandler,
} from "../src/library/diff/diffEventBridge";

describe("diffEventBridge", () => {
  afterEach(() => {
    setOpenDiffTabHandler(null);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("delivers a diff-open signal emitted before the handler registers", () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const payload = {
      filePath: "src/example.ts",
      originalContent: "const value = 1;\n",
      modifiedContent: "const value = 2;\n",
      diffContent: "@@ -1 +1 @@\n-const value = 1;\n+const value = 2;\n",
    };

    openDiffTab(payload);

    const handler = jest.fn();
    setOpenDiffTabHandler(handler);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(payload);
  });

  it("warns and expires queued signals when no handler registers", () => {
    jest.useFakeTimers();
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    openDiffTab({ filePath: "src/expired.ts", diffContent: "large diff" });
    expect(warnSpy).toHaveBeenCalledWith(
      "[diff-bridge] openDiffTab queued before handler registered",
    );

    jest.advanceTimersByTime(10_000);

    const handler = jest.fn();
    setOpenDiffTabHandler(handler);

    expect(handler).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      "[diff-bridge] discarded 1 expired openDiffTab payload(s)",
    );
  });

  it("drops expired signals on registration when the expiry timer was throttled", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-07-25T00:00:00.000Z"));
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    openDiffTab({ filePath: "src/stale.ts", diffContent: "stale diff" });
    jest.setSystemTime(new Date("2026-07-25T00:00:10.000Z"));

    const handler = jest.fn();
    setOpenDiffTabHandler(handler);

    expect(handler).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      "[diff-bridge] discarded 1 expired openDiffTab payload(s)",
    );
  });

  it("bounds the pending queue and retains the newest signals", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    for (let index = 0; index < 30; index += 1) {
      openDiffTab({ filePath: `src/file-${index}.ts` });
    }

    const handler = jest.fn();
    setOpenDiffTabHandler(handler);

    expect(handler).toHaveBeenCalledTimes(25);
    expect(handler).not.toHaveBeenCalledWith({ filePath: "src/file-0.ts" });
    expect(handler).toHaveBeenCalledWith({ filePath: "src/file-29.ts" });
    expect(warnSpy).toHaveBeenCalledWith(
      "[diff-bridge] evicted 1 queued openDiffTab payload(s)",
    );
  });

  it("does not retain a payload larger than the queue text budget", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    openDiffTab({
      filePath: "src/oversized.ts",
      diffContent: "x".repeat(4 * 1024 * 1024 + 1),
    });

    const handler = jest.fn();
    setOpenDiffTabHandler(handler);

    expect(handler).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      "[diff-bridge] openDiffTab payload too large to queue before handler registration",
    );
  });

  it("counts nested session text toward the queue text budget", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    openDiffTab({
      filePath: "src/session-only.ts",
      session: {
        filePath: "src/session-only.ts",
        originalContent: "",
        modifiedContent: "",
        diffContent: "x".repeat(4 * 1024 * 1024 + 1),
        hunks: [],
      },
    });

    const handler = jest.fn();
    setOpenDiffTabHandler(handler);

    expect(handler).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      "[diff-bridge] openDiffTab payload too large to queue before handler registration",
    );
  });

  it("handles cyclic session objects while measuring retained text", () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const session: Record<string, unknown> = { diffContent: "small diff" };
    session.self = session;
    const payload = { filePath: "src/cyclic.ts", session };

    openDiffTab(payload);

    const handler = jest.fn();
    setOpenDiffTabHandler(handler);

    expect(handler).toHaveBeenCalledWith(payload);
  });

  it("continues to dispatch immediately after registration", () => {
    const handler = jest.fn();
    setOpenDiffTabHandler(handler);

    const payload = { filePath: "src/registered.ts" };
    openDiffTab(payload);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(payload);
  });
});