export const APP_ZOOM_STORAGE_KEYS = {
  global: "iris_zoom_level",
};

export const APP_UI_ZOOM_CONFIG = {
  step: 0.1,
  commandStep: 1,
  min: -4,
  max: 4,
  defaultValue: 0,
};

export const APP_EDITOR_ZOOM_CONFIG = {
  step: 0.1,
  commandStep: 1,
  min: -4,
  max: 4,
  defaultValue: 0,
};

type ZoomShortcutKeyboardEvent = {
  key?: string;
  code?: string;
  shiftKey?: boolean;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type StyleTargetLike = Pick<CSSStyleDeclaration, "setProperty">;

export const isZoomInShortcut = (event: ZoomShortcutKeyboardEvent) =>
  event.key === "+" ||
  event.key === "=" ||
  event.code === "Equal" ||
  event.code === "NumpadAdd";

export const isZoomOutShortcut = (event: ZoomShortcutKeyboardEvent) =>
  event.key === "-" ||
  event.key === "_" ||
  event.code === "Minus" ||
  event.code === "NumpadSubtract";

export const isZoomResetShortcut = (event: ZoomShortcutKeyboardEvent) =>
  !event.shiftKey &&
  (event.key === "0" ||
    event.code === "Digit0" ||
    event.code === "Numpad0");

export const uiZoomLevelToScale = (value: number): number =>
  Number((1.2 ** clampUiZoomLevel(value)).toFixed(4));

export const editorZoomLevelToScale = (value: number): number =>
  Number((1.2 ** clampEditorZoomLevel(value)).toFixed(4));

const parseStoredUiZoomLevel = (rawValue: string | null): number | null => {
  if (rawValue === null) {
    return null;
  }

  const parsedValue = Number.parseFloat(rawValue);
  if (!Number.isFinite(parsedValue)) {
    return null;
  }

  return clampUiZoomLevel(parsedValue);
};

// Mirrors the window-label detection in desktopWorkspace.ts's getWindowId().
// Duplicated (rather than imported) because these helpers are serialized to
// source text via serializeFunction() for the pre-mount bootstrap script, so
// they must be self-contained with no module imports.
const getBootstrapWindowId = (): string | undefined => {
  if (typeof window === "undefined") {
    return undefined;
  }

  return (window as any).__TAURI_LABEL__;
};

// Per-window zoom overrides are stored by desktopWorkspace.ts's
// saveWindowState() under `iris_window_state_<windowId>`. Reading it here too
// (in addition to the shared global key) lets a single code path resolve the
// *same* zoom value that will end up in React state, so the pre-mount CSS
// bootstrap and the post-mount React state never disagree and cause a
// visible zoom "jump" shortly after startup.
const readWindowZoomOverride = (
  storage: StorageLike | null,
  windowId: string | undefined,
): number | null => {
  if (!storage || !windowId) {
    return null;
  }

  try {
    const raw = storage.getItem(`iris_window_state_${windowId}`);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as { uiZoom?: unknown; editorZoom?: unknown };
    const candidate =
      typeof parsed?.uiZoom === "number"
        ? parsed.uiZoom
        : typeof parsed?.editorZoom === "number"
          ? parsed.editorZoom
          : null;

    if (candidate === null || !Number.isFinite(candidate)) {
      return null;
    }

    return clampUiZoomLevel(candidate);
  } catch {
    return null;
  }
};

export const clampUiZoomLevel = (value: number): number =>
  Math.min(APP_UI_ZOOM_CONFIG.max, Math.max(APP_UI_ZOOM_CONFIG.min, value));

export const clampEditorZoomLevel = (value: number): number =>
  Number(
    Math.min(
      APP_EDITOR_ZOOM_CONFIG.max,
      Math.max(APP_EDITOR_ZOOM_CONFIG.min, value),
    ).toFixed(2),
  );

export const stepUiZoomLevel = (value: number, delta: number): number =>
  clampUiZoomLevel(Number((value + delta).toFixed(2)));

export const stepEditorZoomLevel = (value: number, delta: number): number =>
  clampEditorZoomLevel(Number((value + delta).toFixed(2)));

const readStoredUiZoom = (
  storage: StorageLike | null,
  windowId?: string,
): number => {
  if (!storage) {
    return APP_UI_ZOOM_CONFIG.defaultValue;
  }

  // A per-window zoom override (desktop only) takes precedence over the
  // shared global value. Checking it here — in the same function used by
  // both the pre-mount bootstrap and React's initial state — ensures both
  // resolve to the same value on first paint, instead of the shared value
  // painting first and then jumping to the per-window value once a
  // post-mount effect restores it.
  const windowOverride = readWindowZoomOverride(storage, windowId);
  if (windowOverride !== null) {
    return windowOverride;
  }

  const storedValue = parseStoredUiZoomLevel(
    storage.getItem(APP_ZOOM_STORAGE_KEYS.global),
  );
  if (storedValue !== null) {
    return storedValue;
  }

  return APP_UI_ZOOM_CONFIG.defaultValue;
};

let zoomSuppressTimeout: ReturnType<typeof setTimeout> | null = null;

// Briefly flag the document while zoom changes so global CSS can disable
// transitions/animations, making all sections resize together with no lag.
export const markZoomTransitionActive = (): void => {
  if (typeof document === "undefined") {
    return;
  }

  const root = document.documentElement;
  root.setAttribute("data-app-zooming", "");

  if (zoomSuppressTimeout !== null) {
    clearTimeout(zoomSuppressTimeout);
  }

  zoomSuppressTimeout = setTimeout(() => {
    root.removeAttribute("data-app-zooming");
    zoomSuppressTimeout = null;
  }, 120);
};

export const applyInitialZoomCssVariables = (
  storage: StorageLike | null,
  styleTarget: StyleTargetLike | null,
  windowId?: string,
): void => {
  if (!styleTarget) {
    return;
  }

  const resolvedWindowId = windowId ?? getBootstrapWindowId();
  const globalZoomLevel = readStoredUiZoom(storage, resolvedWindowId);
  const globalZoomScale = String(uiZoomLevelToScale(globalZoomLevel));
  styleTarget.setProperty("--app-ui-zoom", globalZoomScale);
  styleTarget.setProperty("--app-editor-zoom", globalZoomScale);
};

export const getStoredUiZoom = (windowId?: string) => {
  if (typeof window === "undefined") {
    return APP_UI_ZOOM_CONFIG.defaultValue;
  }

  return readStoredUiZoom(window.localStorage, windowId ?? getBootstrapWindowId());
};

const serializeFunction = (
  name: string,
  fn: (...args: any[]) => unknown,
): string => `const ${name} = ${fn.toString()};`;

export const createAppZoomBootstrapScript = () => {
  const helpers: Array<[string, (...args: any[]) => unknown]> = [
    ["clampUiZoomLevel", clampUiZoomLevel],
    ["clampEditorZoomLevel", clampEditorZoomLevel],
    ["uiZoomLevelToScale", uiZoomLevelToScale],
    ["editorZoomLevelToScale", editorZoomLevelToScale],
    ["parseStoredUiZoomLevel", parseStoredUiZoomLevel],
    ["getBootstrapWindowId", getBootstrapWindowId],
    ["readWindowZoomOverride", readWindowZoomOverride],
    ["readStoredUiZoom", readStoredUiZoom],
    ["applyInitialZoomCssVariables", applyInitialZoomCssVariables],
  ];
  const serializedHelpers = helpers
    .map(([name, fn]) => serializeFunction(name, fn))
    .join("\n");

  return `(function () {\nconst APP_ZOOM_STORAGE_KEYS = ${JSON.stringify(
    APP_ZOOM_STORAGE_KEYS,
  )};\nconst APP_UI_ZOOM_CONFIG = ${JSON.stringify(
    APP_UI_ZOOM_CONFIG,
  )};\nconst APP_EDITOR_ZOOM_CONFIG = ${JSON.stringify(
    APP_EDITOR_ZOOM_CONFIG,
  )};\n${serializedHelpers}\napplyInitialZoomCssVariables(window.localStorage, document.documentElement.style);\n})();`;
};
