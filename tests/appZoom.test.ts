import {
  APP_EDITOR_ZOOM_CONFIG,
  APP_UI_ZOOM_CONFIG,
  APP_ZOOM_STORAGE_KEYS,
  applyInitialZoomCssVariables,
  clampEditorZoomLevel,
  clampUiZoomLevel,
  editorZoomLevelToScale,
  isZoomInShortcut,
  isZoomOutShortcut,
  isZoomResetShortcut,
  stepEditorZoomLevel,
  stepUiZoomLevel,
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

  it("supports fractional editor zoom levels", () => {
    expect(clampEditorZoomLevel(2.35)).toBe(2.35);
    expect(clampEditorZoomLevel(99)).toBe(APP_EDITOR_ZOOM_CONFIG.max);
    expect(clampEditorZoomLevel(-99)).toBe(APP_EDITOR_ZOOM_CONFIG.min);
    expect(stepEditorZoomLevel(1.2, 0.1)).toBe(1.3);
  });

  it("uses the same exponential scaling curve for editor and UI zoom", () => {
    expect(editorZoomLevelToScale(0)).toBe(1);
    expect(editorZoomLevelToScale(1)).toBe(1.2);
    expect(editorZoomLevelToScale(-1)).toBe(0.8333);
    expect(editorZoomLevelToScale(2.5)).toBe(1.5774);
    expect(editorZoomLevelToScale(APP_EDITOR_ZOOM_CONFIG.max)).toBe(2.0736);
    expect(editorZoomLevelToScale(APP_EDITOR_ZOOM_CONFIG.min)).toBe(0.4823);
  });

  it("clamps UI zoom levels to configured limits", () => {
    expect(clampUiZoomLevel(99)).toBe(APP_UI_ZOOM_CONFIG.max);
    expect(clampUiZoomLevel(-99)).toBe(APP_UI_ZOOM_CONFIG.min);
    expect(stepUiZoomLevel(APP_UI_ZOOM_CONFIG.max, 1)).toBe(APP_UI_ZOOM_CONFIG.max);
    expect(stepUiZoomLevel(APP_UI_ZOOM_CONFIG.min, -1)).toBe(APP_UI_ZOOM_CONFIG.min);
  });

  it("applies one stored zoom scale globally during bootstrap", () => {
    const values = new Map<string, string>([[APP_ZOOM_STORAGE_KEYS.global, "2"]]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    };
    const appliedStyles = new Map<string, string>();

    applyInitialZoomCssVariables(storage, {
      setProperty: (name: string, value: string | null) => {
        appliedStyles.set(name, value ?? "");
      },
    });

    expect(appliedStyles.get("--app-ui-zoom")).toBe("1.44");
    expect(appliedStyles.get("--app-editor-zoom")).toBe("1.44");
  });

  it("prefers a per-window zoom override over the shared global value during bootstrap", () => {
    const values = new Map<string, string>([
      [APP_ZOOM_STORAGE_KEYS.global, "2"],
      ["iris_window_state_window-a", JSON.stringify({ uiZoom: 1 })],
    ]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    };
    const appliedStyles = new Map<string, string>();

    applyInitialZoomCssVariables(
      storage,
      {
        setProperty: (name: string, value: string | null) => {
          appliedStyles.set(name, value ?? "");
        },
      },
      "window-a",
    );

    // Uses the per-window override (zoom level 1 -> scale 1.2), not the
    // shared global value (zoom level 2 -> scale 1.44). This is what keeps
    // the pre-mount bootstrap and the post-mount React state consistent so
    // fonts don't jump to a different size shortly after startup.
    expect(appliedStyles.get("--app-ui-zoom")).toBe("1.2");
    expect(appliedStyles.get("--app-editor-zoom")).toBe("1.2");
  });
});
