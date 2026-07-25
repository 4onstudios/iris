import {
  openDiffTab,
  setOpenDiffTabHandler,
} from "../src/library/diff/diffEventBridge";

describe("diffEventBridge", () => {
  afterEach(() => {
    setOpenDiffTabHandler(null);
  });

  it("delivers a diff-open signal emitted before the handler registers", () => {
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

  it("continues to dispatch immediately after registration", () => {
    const handler = jest.fn();
    setOpenDiffTabHandler(handler);

    const payload = { filePath: "src/registered.ts" };
    openDiffTab(payload);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(payload);
  });
});