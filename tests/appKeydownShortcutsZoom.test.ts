import { APP_EDITOR_ZOOM_CONFIG, APP_UI_ZOOM_CONFIG } from "../src/library/appZoom";
import { createAppKeydownHandler } from "../src/library/shortcuts/appKeydownShortcuts";

describe("createAppKeydownHandler zoom behavior", () => {
  const buildHandler = (
    setUiZoom: jest.Mock,
    setEditorZoom: jest.Mock,
  ) =>
    createAppKeydownHandler({
      isSettingsOpen: false,
      isSplitView: false,
      getActiveImageControls: () => null,
      toggleTerminal: jest.fn(),
      toggleSidebar: jest.fn(),
      toggleChatBot: jest.fn(),
      focusQuickOpen: jest.fn(),
      toggleSettings: jest.fn(),
      closeSettings: jest.fn(),
      saveCurrentFile: jest.fn(),
      viewCurrentDiff: jest.fn(),
      openSplitView: jest.fn(),
      closeSplitView: jest.fn(),
      setUiZoom,
      setEditorZoom,
    });

  const makeZoomEvent = ({ altKey = false, key = "=", code = "Equal" } = {}) =>
    ({
      metaKey: true,
      ctrlKey: false,
      altKey,
      shiftKey: false,
      key,
      code,
      target: document.body,
      preventDefault: jest.fn(),
      stopPropagation: jest.fn(),
    } as unknown as KeyboardEvent);

  it("applies Cmd/Ctrl +/- to both UI and editor zoom", () => {
    const setUiZoom = jest.fn();
    const setEditorZoom = jest.fn();
    const handler = buildHandler(setUiZoom, setEditorZoom);

    handler(makeZoomEvent());

    expect(setUiZoom).toHaveBeenCalledTimes(1);
    expect(setEditorZoom).toHaveBeenCalledTimes(1);

    const uiUpdater = setUiZoom.mock.calls[0][0] as (prev: number) => number;
    expect(uiUpdater(0)).toBe(APP_UI_ZOOM_CONFIG.commandStep);

    const editorUpdater = setEditorZoom.mock.calls[0][0] as (prev: number) => number;
    expect(editorUpdater(0)).toBe(APP_EDITOR_ZOOM_CONFIG.commandStep);
  });

  it("applies Cmd/Ctrl + Alt +/- to editor zoom only", () => {
    const setUiZoom = jest.fn();
    const setEditorZoom = jest.fn();
    const handler = buildHandler(setUiZoom, setEditorZoom);

    handler(makeZoomEvent({ altKey: true }));

    expect(setEditorZoom).toHaveBeenCalledTimes(1);
    expect(setUiZoom).not.toHaveBeenCalled();

    const updater = setEditorZoom.mock.calls[0][0] as (prev: number) => number;
    expect(updater(0)).toBe(APP_EDITOR_ZOOM_CONFIG.commandStep);
  });

  it("resets both UI and editor zoom on Cmd/Ctrl+0 without Alt", () => {
    const setUiZoom = jest.fn();
    const setEditorZoom = jest.fn();
    const handler = buildHandler(setUiZoom, setEditorZoom);

    handler(makeZoomEvent({ key: "0", code: "Digit0" }));

    expect(setUiZoom).toHaveBeenCalledWith(APP_UI_ZOOM_CONFIG.defaultValue);
    expect(setEditorZoom).toHaveBeenCalledWith(APP_EDITOR_ZOOM_CONFIG.defaultValue);
  });

  it("applies Cmd/Ctrl + plus zoom while focused in an input", () => {
    const setUiZoom = jest.fn();
    const setEditorZoom = jest.fn();
    const handler = buildHandler(setUiZoom, setEditorZoom);
    const input = document.createElement("input");

    handler({
      ...makeZoomEvent(),
      target: input,
    } as KeyboardEvent);

    expect(setUiZoom).toHaveBeenCalledTimes(1);
    expect(setEditorZoom).toHaveBeenCalledTimes(1);
  });
});
