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
  min: -8,
  max: 8,
  defaultValue: 0,
};

export const APP_EDITOR_ZOOM_CONFIG = {
  step: 1,
  min: -5,
  max: 20,
  defaultValue: 0,
};

export const uiZoomLevelToScale = (value) =>
  Number((1.2 ** clampUiZoomLevel(value)).toFixed(4));

const uiScaleToLevel = (value) =>
  clampUiZoomLevel(
    Number((Math.log(clampLegacyUiScale(value)) / Math.log(1.2)).toFixed(2)),
  );

export const editorZoomLevelToScale = (value) =>
  Number((1 + clampEditorZoomLevel(value) * 0.1).toFixed(2));

const editorScaleToLevel = (value) =>
  clampEditorZoomLevel(Math.round((clampLegacyUiScale(value) - 1) / 0.1));

const clampLegacyUiScale = (value) => Math.min(1.6, Math.max(0.7, value));

const parseStoredUiZoomLevel = (rawValue) => {
  if (rawValue === null) {
    return null;
  }

  const parsedValue = Number.parseFloat(rawValue);
  if (!Number.isFinite(parsedValue)) {
    return null;
  }

  return clampUiZoomLevel(parsedValue);
};

const parseStoredLegacyUiScale = (rawValue) => {
  if (rawValue === null) {
    return null;
  }

  const parsedValue = Number.parseFloat(rawValue);
  if (!Number.isFinite(parsedValue)) {
    return null;
  }

  return clampLegacyUiScale(parsedValue);
};

const parseStoredEditorZoomLevel = (rawValue) => {
  if (rawValue === null) {
    return null;
  }

  const parsedValue = Number.parseFloat(rawValue);
  if (!Number.isFinite(parsedValue)) {
    return null;
  }

  return clampEditorZoomLevel(parsedValue);
};

export const clampUiZoomLevel = (value) =>
  Math.min(APP_UI_ZOOM_CONFIG.max, Math.max(APP_UI_ZOOM_CONFIG.min, value));

export const clampEditorZoomLevel = (value) =>
  Math.min(
    APP_EDITOR_ZOOM_CONFIG.max,
    Math.max(APP_EDITOR_ZOOM_CONFIG.min, Math.trunc(value)),
  );

export const stepUiZoomLevel = (value, delta) =>
  clampUiZoomLevel(Number((value + delta).toFixed(2)));

export const stepEditorZoomLevel = (value, delta) =>
  clampEditorZoomLevel(value + delta);

export const migrateLegacyZoomStorage = (storage) => {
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

  migrateLegacyZoomStorage(window.localStorage);

  const storedValue = parseStoredUiZoomLevel(
    window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.ui),
  );
  if (storedValue !== null) {
    return storedValue;
  }

  const legacyUiValue = parseStoredLegacyUiScale(
    window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.uiLegacy),
  );
  if (legacyUiValue !== null) {
    const migratedLevel = uiScaleToLevel(legacyUiValue);
    window.localStorage.setItem(
      APP_ZOOM_STORAGE_KEYS.ui,
      String(migratedLevel),
    );
    window.localStorage.removeItem(APP_ZOOM_STORAGE_KEYS.uiLegacy);
    return migratedLevel;
  }

  const storedUiZoom = window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.ui);
  const storedEditorZoom = window.localStorage.getItem(
    APP_ZOOM_STORAGE_KEYS.editor,
  );

  if (storedUiZoom === null && storedEditorZoom === null) {
    const legacyValue = parseStoredLegacyUiScale(
      window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.legacy),
    );
    if (legacyValue !== null) {
      return uiScaleToLevel(legacyValue);
    }
  }

  return APP_UI_ZOOM_CONFIG.defaultValue;
};

export const getStoredEditorZoomLevel = () => {
  if (typeof window === "undefined") {
    return APP_EDITOR_ZOOM_CONFIG.defaultValue;
  }

  migrateLegacyZoomStorage(window.localStorage);

  const storedValue = parseStoredEditorZoomLevel(
    window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.editor),
  );
  if (storedValue !== null) {
    return storedValue;
  }

  const legacyEditorValue = parseStoredLegacyUiScale(
    window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.editorLegacy),
  );
  if (legacyEditorValue !== null) {
    const migratedLevel = editorScaleToLevel(legacyEditorValue);
    window.localStorage.setItem(
      APP_ZOOM_STORAGE_KEYS.editor,
      String(migratedLevel),
    );
    window.localStorage.removeItem(APP_ZOOM_STORAGE_KEYS.editorLegacy);
    return migratedLevel;
  }

  const storedUiZoom = window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.ui);
  const storedEditorZoom = window.localStorage.getItem(
    APP_ZOOM_STORAGE_KEYS.editor,
  );

  if (storedUiZoom === null && storedEditorZoom === null) {
    const legacyValue = parseStoredLegacyUiScale(
      window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.legacy),
    );
    if (legacyValue !== null) {
      return editorScaleToLevel(legacyValue);
    }
  }

  return APP_EDITOR_ZOOM_CONFIG.defaultValue;
};
