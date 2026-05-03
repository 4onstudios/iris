import {
  isZoomInShortcut,
  isZoomOutShortcut,
  isZoomResetShortcut,
} from "../src/library/appZoom";

describe("zoom shortcuts", () => {
  it("matches VS Code style zoom-in shortcuts", () => {
    expect(isZoomInShortcut({ key: "=", code: "Equal", shiftKey: false })).toBe(true);
    expect(isZoomInShortcut({ key: "+", code: "Equal", shiftKey: true })).toBe(true);
    expect(isZoomInShortcut({ key: "+", code: "NumpadAdd", shiftKey: false })).toBe(true);
  });

  it("matches zoom-out shortcuts", () => {
    expect(isZoomOutShortcut({ key: "-", code: "Minus", shiftKey: false })).toBe(true);
    expect(isZoomOutShortcut({ key: "_", code: "Minus", shiftKey: true })).toBe(true);
    expect(isZoomOutShortcut({ key: "-", code: "NumpadSubtract", shiftKey: false })).toBe(true);
  });

  it("matches reset only without shift", () => {
    expect(isZoomResetShortcut({ key: "0", code: "Digit0", shiftKey: false })).toBe(true);
    expect(isZoomResetShortcut({ key: "0", code: "Numpad0", shiftKey: false })).toBe(true);
    expect(isZoomResetShortcut({ key: ")", code: "Digit0", shiftKey: true })).toBe(false);
  });

  it("does not cross-match unrelated shortcuts", () => {
    expect(isZoomInShortcut({ key: "-", code: "Minus", shiftKey: false })).toBe(false);
    expect(isZoomOutShortcut({ key: "=", code: "Equal", shiftKey: false })).toBe(false);
    expect(isZoomResetShortcut({ key: "=", code: "Equal", shiftKey: false })).toBe(false);
  });
});