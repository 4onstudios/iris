export const APP_ZOOM_STORAGE_KEYS = {
  legacy: "iris_app_zoom",
  ui: "iris_ui_zoom",
  editor: "iris_editor_zoom",
};

export const APP_ZOOM_CONFIG = {
  step: 0.1,
  min: 0.7,
  max: 1.6,
  defaultValue: 0.7,
};

const parseStoredZoomValue = (rawValue) => {
  if (rawValue === null) {
    return null;
  }

  const parsedValue = Number.parseFloat(rawValue);
  if (!Number.isFinite(parsedValue)) {
    return null;
  }

  return clampZoom(parsedValue);
};

export const clampZoom = (value) =>
  Math.min(APP_ZOOM_CONFIG.max, Math.max(APP_ZOOM_CONFIG.min, value));

export const stepZoom = (value, delta) =>
  clampZoom(Number((value + delta).toFixed(2)));

export const migrateLegacyZoomStorage = (storage) => {
  const resolvedStorage =
    storage ?? (typeof window !== "undefined" ? window.localStorage : null);

  if (!resolvedStorage) {
    return null;
  }

  const storedUiZoom = resolvedStorage.getItem(APP_ZOOM_STORAGE_KEYS.ui);
  const storedEditorZoom = resolvedStorage.getItem(
    APP_ZOOM_STORAGE_KEYS.editor,
  );
  const storedLegacyZoom = resolvedStorage.getItem(
    APP_ZOOM_STORAGE_KEYS.legacy,
  );
  const parsedLegacyZoom = parseStoredZoomValue(storedLegacyZoom);

  if (parsedLegacyZoom === null) {
    return null;
  }

  if (storedUiZoom === null || storedEditorZoom === null) {
    const normalizedLegacyZoom = String(parsedLegacyZoom);
    resolvedStorage.setItem(APP_ZOOM_STORAGE_KEYS.ui, normalizedLegacyZoom);
    resolvedStorage.setItem(APP_ZOOM_STORAGE_KEYS.editor, normalizedLegacyZoom);
    resolvedStorage.removeItem(APP_ZOOM_STORAGE_KEYS.legacy);
    return parsedLegacyZoom;
  }

  resolvedStorage.removeItem(APP_ZOOM_STORAGE_KEYS.legacy);
  return null;
};

export const getStoredZoom = (storageKey) => {
  if (typeof window === "undefined") {
    return APP_ZOOM_CONFIG.defaultValue;
  }

  migrateLegacyZoomStorage(window.localStorage);

  const storedValue = parseStoredZoomValue(
    window.localStorage.getItem(storageKey),
  );
  if (storedValue !== null) {
    return storedValue;
  }

  const storedUiZoom = window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.ui);
  const storedEditorZoom = window.localStorage.getItem(
    APP_ZOOM_STORAGE_KEYS.editor,
  );

  if (storedUiZoom === null && storedEditorZoom === null) {
    const legacyValue = parseStoredZoomValue(
      window.localStorage.getItem(APP_ZOOM_STORAGE_KEYS.legacy),
    );
    if (legacyValue !== null) {
      return legacyValue;
    }
  }

  return APP_ZOOM_CONFIG.defaultValue;
};
