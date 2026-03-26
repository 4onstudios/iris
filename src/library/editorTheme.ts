import { THEME_MODES, normalizeThemeMode } from "./theme";

export const EDITOR_THEME_STORAGE_KEY = "settings.editorTheme";

export const EDITOR_THEMES = {
  appTheme: "app-theme",
  iris: "iris",
  oneDark: "one-dark",
  githubDark: "github-dark",
  tokyoNight: "tokyo-night",
  quietLight: "quiet-light",
} as const;

export type EditorThemeId =
  (typeof EDITOR_THEMES)[keyof typeof EDITOR_THEMES];

export const DEFAULT_EDITOR_THEME: EditorThemeId = EDITOR_THEMES.appTheme;

export const EDITOR_THEME_OPTIONS = [
  {
    value: EDITOR_THEMES.appTheme,
    label: "Use App Color Theme",
  },
  {
    value: EDITOR_THEMES.iris,
    label: "Iris Default",
  },
  {
    value: EDITOR_THEMES.oneDark,
    label: "One Dark",
  },
  {
    value: EDITOR_THEMES.githubDark,
    label: "GitHub Dark",
  },
  {
    value: EDITOR_THEMES.tokyoNight,
    label: "Tokyo Night",
  },
  {
    value: EDITOR_THEMES.quietLight,
    label: "Quiet Light",
  },
];

export const normalizeEditorTheme = (value?: string | null): EditorThemeId => {
  if (value === EDITOR_THEMES.appTheme) {
    return EDITOR_THEMES.appTheme;
  }

  if (value === EDITOR_THEMES.oneDark) {
    return EDITOR_THEMES.oneDark;
  }

  if (value === EDITOR_THEMES.githubDark) {
    return EDITOR_THEMES.githubDark;
  }

  if (value === EDITOR_THEMES.tokyoNight) {
    return EDITOR_THEMES.tokyoNight;
  }

  if (value === EDITOR_THEMES.quietLight) {
    return EDITOR_THEMES.quietLight;
  }

  return DEFAULT_EDITOR_THEME;
};

export const getEditorThemeForAppTheme = (
  appThemeMode?: string | null,
): EditorThemeId => {
  const normalizedAppTheme = normalizeThemeMode(appThemeMode);

  switch (normalizedAppTheme) {
    case THEME_MODES.oneDark:
      return EDITOR_THEMES.oneDark;
    case THEME_MODES.githubDark:
      return EDITOR_THEMES.githubDark;
    case THEME_MODES.tokyoNight:
      return EDITOR_THEMES.tokyoNight;
    case THEME_MODES.quietLight:
      return EDITOR_THEMES.quietLight;
    case THEME_MODES.light:
      return EDITOR_THEMES.iris;
    case THEME_MODES.dark:
    default:
      return EDITOR_THEMES.iris;
  }
};

export const resolveEditorTheme = (
  editorThemeId?: string | null,
  appThemeMode?: string | null,
): EditorThemeId => {
  const normalizedEditorTheme = normalizeEditorTheme(editorThemeId);

  if (normalizedEditorTheme === EDITOR_THEMES.appTheme) {
    return getEditorThemeForAppTheme(appThemeMode);
  }

  return normalizedEditorTheme;
};

export const getStoredEditorTheme = (storage?: Storage | null) => {
  const resolvedStorage =
    storage ?? (typeof window !== "undefined" ? window.localStorage : null);

  if (!resolvedStorage) {
    return DEFAULT_EDITOR_THEME;
  }

  return normalizeEditorTheme(
    resolvedStorage.getItem(EDITOR_THEME_STORAGE_KEY),
  );
};