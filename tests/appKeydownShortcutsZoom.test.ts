import { APP_UI_ZOOM_CONFIG } from "../src/library/appZoom";
import { createAppKeydownHandler } from "../src/library/shortcuts/appKeydownShortcuts";

describe("createAppKeydownHandler zoom behavior", () => {
  const buildHandler = (
    setUiZoom: jest.Mock,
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

  it("applies Cmd/Ctrl +/- through the global zoom setter", () => {
    const setUiZoom = jest.fn();
    const handler = buildHandler(setUiZoom);

    handler(makeZoomEvent());

    expect(setUiZoom).toHaveBeenCalledTimes(1);

    const uiUpdater = setUiZoom.mock.calls[0][0] as (prev: number) => number;
    expect(uiUpdater(0)).toBe(APP_UI_ZOOM_CONFIG.commandStep);
  });

  it("keeps Cmd/Ctrl + Alt +/- on the same global zoom path", () => {
    const setUiZoom = jest.fn();
    const handler = buildHandler(setUiZoom);

    handler(makeZoomEvent({ altKey: true }));

    expect(setUiZoom).toHaveBeenCalledTimes(1);

    const updater = setUiZoom.mock.calls[0][0] as (prev: number) => number;
    expect(updater(0)).toBe(APP_UI_ZOOM_CONFIG.commandStep);
  });

  it("resets both UI and editor zoom on Cmd/Ctrl+0 without Alt", () => {
    const setUiZoom = jest.fn();
    const handler = buildHandler(setUiZoom);

    handler(makeZoomEvent({ key: "0", code: "Digit0" }));

    expect(setUiZoom).toHaveBeenCalledWith(APP_UI_ZOOM_CONFIG.defaultValue);
  });

  it("applies Cmd/Ctrl + plus zoom while focused in an input", () => {
    const setUiZoom = jest.fn();
    const handler = buildHandler(setUiZoom);
    const input = document.createElement("input");

    handler({
      ...makeZoomEvent(),
      target: input,
    } as KeyboardEvent);

    expect(setUiZoom).toHaveBeenCalledTimes(1);
  });
});
