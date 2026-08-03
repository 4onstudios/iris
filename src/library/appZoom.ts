export const APP_ZOOM_STORAGE_KEYS = {
  legacy: "iris_app_zoom",
  ui: "iris_ui_zoom_level",
  uiLegacy: "iris_ui_zoom",
  editor: "iris_editor_zoom_level",
  editorLegacy: "iris_editor_zoom",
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
  min: -5,
  max: 20,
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

const uiScaleToLevel = (value: number): number =>
  clampUiZoomLevel(
    Number((Math.log(clampLegacyUiScale(value)) / Math.log(1.2)).toFixed(2)),
  );

export const editorZoomLevelToScale = (value: number): number =>
  Number((1 + 0.1 * clampEditorZoomLevel(value)).toFixed(4));

const editorScaleToLevel = (value: number): number =>
  clampEditorZoomLevel(Number(((value - 1) / 0.1).toFixed(2)));

const clampLegacyUiScale = (value: number): number =>
  Math.min(1.6, Math.max(0.7, value));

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

const parseStoredLegacyUiScale = (rawValue: string | null): number | null => {
  if (rawValue === null) {
    return null;
  }

  const parsedValue = Number.parseFloat(rawValue);
  if (!Number.isFinite(parsedValue)) {
    return null;
  }

  return clampLegacyUiScale(parsedValue);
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

  migrateLegacyZoomStorage(storage);

  const storedValue = parseStoredUiZoomLevel(
    storage.getItem(APP_ZOOM_STORAGE_KEYS.ui),
  );
  if (storedValue !== null) {
    return storedValue;
  }

  const legacyUiValue = parseStoredLegacyUiScale(
    storage.getItem(APP_ZOOM_STORAGE_KEYS.uiLegacy),
  );
  if (legacyUiValue !== null) {
    const migratedLevel = uiScaleToLevel(legacyUiValue);
    storage.setItem(APP_ZOOM_STORAGE_KEYS.ui, String(migratedLevel));
    storage.removeItem(APP_ZOOM_STORAGE_KEYS.uiLegacy);
    return migratedLevel;
  }

  const storedUiZoom = storage.getItem(APP_ZOOM_STORAGE_KEYS.ui);
  const storedEditorZoom = storage.getItem(APP_ZOOM_STORAGE_KEYS.editor);

  if (storedUiZoom === null && storedEditorZoom === null) {
    const legacyValue = parseStoredLegacyUiScale(
      storage.getItem(APP_ZOOM_STORAGE_KEYS.legacy),
    );
    if (legacyValue !== null) {
      return uiScaleToLevel(legacyValue);
    }
  }

  return APP_UI_ZOOM_CONFIG.defaultValue;
};

const readStoredEditorZoomLevel = (storage: StorageLike | null): number => {
  if (!storage) {
    return APP_EDITOR_ZOOM_CONFIG.defaultValue;
  }

  migrateLegacyZoomStorage(storage);

  const storedValue = parseStoredEditorZoomLevel(
    storage.getItem(APP_ZOOM_STORAGE_KEYS.editor),
  );
  if (storedValue !== null) {
    return storedValue;
  }

  const legacyEditorValue = parseStoredLegacyUiScale(
    storage.getItem(APP_ZOOM_STORAGE_KEYS.editorLegacy),
  );
  if (legacyEditorValue !== null) {
    const migratedLevel = editorScaleToLevel(legacyEditorValue);
    storage.setItem(APP_ZOOM_STORAGE_KEYS.editor, String(migratedLevel));
    storage.removeItem(APP_ZOOM_STORAGE_KEYS.editorLegacy);
    return migratedLevel;
  }

  const storedUiZoom = storage.getItem(APP_ZOOM_STORAGE_KEYS.ui);
  const storedEditorZoom = storage.getItem(APP_ZOOM_STORAGE_KEYS.editor);

  if (storedUiZoom === null && storedEditorZoom === null) {
    const legacyValue = parseStoredLegacyUiScale(
      storage.getItem(APP_ZOOM_STORAGE_KEYS.legacy),
    );
    if (legacyValue !== null) {
      return editorScaleToLevel(legacyValue);
    }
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

  styleTarget.setProperty(
    "--app-ui-zoom",
    String(uiZoomLevelToScale(readStoredUiZoom(storage))),
  );
  styleTarget.setProperty(
    "--app-editor-zoom",
    String(editorZoomLevelToScale(readStoredEditorZoomLevel(storage))),
  );
};

export const migrateLegacyZoomStorage = (
  storage: StorageLike | null,
): number | null => {
  const resolvedStorage =
    storage ?? (typeof window !== "undefined" ? window.localStorage : null);

  if (!resolvedStorage) {
    return null;
  }

  const storedUiZoom = resolvedStorage.getItem(APP_ZOOM_STORAGE_KEYS.ui);
  const storedLegacyUiZoom = resolvedStorage.getItem(
    APP_ZOOM_STORAGE_KEYS.uiLegacy,
  );
  const storedEditorZoom = resolvedStorage.getItem(
    APP_ZOOM_STORAGE_KEYS.editor,
  );
  const storedLegacyEditorZoom = resolvedStorage.getItem(
    APP_ZOOM_STORAGE_KEYS.editorLegacy,
  );
  const storedLegacyZoom = resolvedStorage.getItem(
    APP_ZOOM_STORAGE_KEYS.legacy,
  );
  const parsedLegacyZoom = parseStoredLegacyUiScale(storedLegacyZoom);

  if (storedUiZoom === null) {
    const parsedLegacyUiZoom = parseStoredLegacyUiScale(storedLegacyUiZoom);
    if (parsedLegacyUiZoom !== null) {
      resolvedStorage.setItem(
        APP_ZOOM_STORAGE_KEYS.ui,
        String(uiScaleToLevel(parsedLegacyUiZoom)),
      );
      resolvedStorage.removeItem(APP_ZOOM_STORAGE_KEYS.uiLegacy);
    }
  }

  if (storedEditorZoom === null) {
    const parsedLegacyEditorZoom = parseStoredLegacyUiScale(
      storedLegacyEditorZoom,
    );
    if (parsedLegacyEditorZoom !== null) {
      resolvedStorage.setItem(
        APP_ZOOM_STORAGE_KEYS.editor,
        String(editorScaleToLevel(parsedLegacyEditorZoom)),
      );
      resolvedStorage.removeItem(APP_ZOOM_STORAGE_KEYS.editorLegacy);
    }
  }

  if (parsedLegacyZoom === null) {
    return null;
  }

  if (storedUiZoom === null && storedLegacyUiZoom === null) {
    resolvedStorage.setItem(
      APP_ZOOM_STORAGE_KEYS.ui,
      String(uiScaleToLevel(parsedLegacyZoom)),
    );
  }

  if (storedEditorZoom === null && storedLegacyEditorZoom === null) {
    resolvedStorage.setItem(
      APP_ZOOM_STORAGE_KEYS.editor,
      String(editorScaleToLevel(parsedLegacyZoom)),
    );
  }

  resolvedStorage.removeItem(APP_ZOOM_STORAGE_KEYS.legacy);
  return parsedLegacyZoom;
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
    ["clampLegacyUiScale", clampLegacyUiScale],
    ["clampUiZoomLevel", clampUiZoomLevel],
    ["clampEditorZoomLevel", clampEditorZoomLevel],
    ["uiZoomLevelToScale", uiZoomLevelToScale],
    ["uiScaleToLevel", uiScaleToLevel],
    ["editorZoomLevelToScale", editorZoomLevelToScale],
    ["editorScaleToLevel", editorScaleToLevel],
    ["parseStoredUiZoomLevel", parseStoredUiZoomLevel],
    ["parseStoredLegacyUiScale", parseStoredLegacyUiScale],
    ["parseStoredEditorZoomLevel", parseStoredEditorZoomLevel],
    ["migrateLegacyZoomStorage", migrateLegacyZoomStorage],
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
