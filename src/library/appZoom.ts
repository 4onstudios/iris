export const APP_ZOOM_STORAGE_KEYS = {
  global: "iris_zoom_level",
  ui: "iris_zoom_level",
  editor: "iris_zoom_level",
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

const parseStoredEditorZoomLevel = (rawValue: string | null): number | null => {
  if (rawValue === null) {
    return null;
  }

  const parsedValue = Number.parseFloat(rawValue);
  if (!Number.isFinite(parsedValue)) {
    return null;
  }

  return clampEditorZoomLevel(parsedValue);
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

const readStoredUiZoom = (storage: StorageLike | null): number => {
  if (!storage) {
    return APP_UI_ZOOM_CONFIG.defaultValue;
  }

  const storedValue = parseStoredUiZoomLevel(
    storage.getItem(APP_ZOOM_STORAGE_KEYS.global),
  );
  if (storedValue !== null) {
    return storedValue;
  }

  return APP_UI_ZOOM_CONFIG.defaultValue;
};

const readStoredEditorZoomLevel = (storage: StorageLike | null): number => {
  if (!storage) {
    return APP_EDITOR_ZOOM_CONFIG.defaultValue;
  }

  const storedValue = parseStoredEditorZoomLevel(
    storage.getItem(APP_ZOOM_STORAGE_KEYS.global),
  );
  if (storedValue !== null) {
    return storedValue;
  }

  return APP_EDITOR_ZOOM_CONFIG.defaultValue;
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
): void => {
  if (!styleTarget) {
    return;
  }

  const globalZoomLevel = readStoredUiZoom(storage);
  const globalZoomScale = String(uiZoomLevelToScale(globalZoomLevel));
  styleTarget.setProperty("--app-ui-zoom", globalZoomScale);
  styleTarget.setProperty("--app-editor-zoom", globalZoomScale);
};

export const getStoredUiZoom = () => {
  if (typeof window === "undefined") {
    return APP_UI_ZOOM_CONFIG.defaultValue;
  }

  return readStoredUiZoom(window.localStorage);
};

export const getStoredEditorZoomLevel = () => {
  if (typeof window === "undefined") {
    return APP_EDITOR_ZOOM_CONFIG.defaultValue;
  }

  return readStoredEditorZoomLevel(window.localStorage);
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
    ["parseStoredEditorZoomLevel", parseStoredEditorZoomLevel],
    ["readStoredUiZoom", readStoredUiZoom],
    ["readStoredEditorZoomLevel", readStoredEditorZoomLevel],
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
