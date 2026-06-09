/**
 * @jest-environment jsdom
 */

import { eventBus, Events } from "../src/library/eventBus";

describe("force open diff tab via eventBus", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("emits OPEN_DIFF_TAB with the expected payload shape", () => {
    const received: unknown[] = [];
    const unsubscribe = eventBus.subscribe(Events.OPEN_DIFF_TAB, (data) => {
      received.push(data);
    });

    eventBus.emit(Events.OPEN_DIFF_TAB, {
      filePath: "/path/to/your/file.ts",
      originalContent: "const x = 1;\n",
      modifiedContent: "const x = 42;\n",
      diffContent:
        "--- a/file.ts\n+++ b/file.ts\n@@ -1 +1 @@\n-const x = 1;\n+const x = 42;\n",
      linesAdded: 1,
      linesRemoved: 1,
      fileExisted: true,
      diffKey: "test-diff-001",
    });

    unsubscribe();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      filePath: "/path/to/your/file.ts",
      originalContent: "const x = 1;\n",
      modifiedContent: "const x = 42;\n",
      linesAdded: 1,
      linesRemoved: 1,
    });
  });

  it("replays the last buffered event to a late subscriber (bus buffering behaviour)", () => {
    // The eventBus buffers the most-recent emission per event key and replays
    // it immediately to any new subscriber that attaches after the fact.
    eventBus.emit(Events.OPEN_DIFF_TAB, { filePath: "early.ts" });

    const received: unknown[] = [];
    const unsubscribe = eventBus.subscribe(Events.OPEN_DIFF_TAB, (data) => {
      received.push(data);
    });

    unsubscribe();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ filePath: "early.ts" });
  });
});
