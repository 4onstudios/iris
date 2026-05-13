import { THEME_MODES, normalizeThemeMode } from "./theme";

export const EDITOR_THEME_STORAGE_KEY = "settings.editorTheme";

export const EDITOR_THEMES = {
  appTheme: "app-theme",
  iris: "iris",
  oneDark: "one-dark",
  githubDark: "github-dark",
  tokyoNight: "tokyo-night",
  quietLight: "quiet-light",
  prismDark: "prism-dark",
  prismLight: "prism-light",
  coy: "coy",
  funky: "funky",
  okaidia: "okaidia",
  solarizedLight: "solarized-light",
  tomorrow: "tomorrow",
  twilight: "twilight",
  atomDark: "atom-dark",
  dracula: "dracula",
  hopscotch: "hopscotch",
  pojoaque: "pojoaque",
  xonokai: "xonokai",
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
    label: "AIRIS Default",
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
  {
    value: EDITOR_THEMES.prismDark,
    label: "Prism Dark",
  },
  {
    value: EDITOR_THEMES.prismLight,
    label: "Prism Light",
  },
  {
    value: EDITOR_THEMES.coy,
    label: "Coy",
  },
  {
    value: EDITOR_THEMES.funky,
    label: "Funky",
  },
  {
    value: EDITOR_THEMES.okaidia,
    label: "Okaidia",
  },
  {
    value: EDITOR_THEMES.solarizedLight,
    label: "Solarized Light",
  },
  {
    value: EDITOR_THEMES.tomorrow,
    label: "Tomorrow",
  },
  {
    value: EDITOR_THEMES.twilight,
    label: "Twilight",
  },
  {
    value: EDITOR_THEMES.atomDark,
    label: "Atom Dark",
  },
  {
    value: EDITOR_THEMES.dracula,
    label: "Dracula",
  },
  {
    value: EDITOR_THEMES.hopscotch,
    label: "Hopscotch",
  },
  {
    value: EDITOR_THEMES.pojoaque,
    label: "Pojoaque",
  },
  {
    value: EDITOR_THEMES.xonokai,
    label: "Xonokai",
  },
];

export const normalizeEditorTheme = (value?: string | null): EditorThemeId => {
  // Check if the value is one of the valid theme values
  const themeValues = Object.values(EDITOR_THEMES);
  if (value && themeValues.includes(value as EditorThemeId)) {
    return value as EditorThemeId;
  }

  return DEFAULT_EDITOR_THEME;
};

export const getEditorThemeForAppTheme = (
  appThemeMode?: string | null,
): EditorThemeId => {
  const normalizedAppTheme = normalizeThemeMode(appThemeMode);

  const directThemeMap: Partial<Record<string, EditorThemeId>> = {
    [THEME_MODES.oneDark]: EDITOR_THEMES.oneDark,
    [THEME_MODES.githubDark]: EDITOR_THEMES.githubDark,
    [THEME_MODES.tokyoNight]: EDITOR_THEMES.tokyoNight,
    [THEME_MODES.quietLight]: EDITOR_THEMES.quietLight,
    [THEME_MODES.atomDark]: EDITOR_THEMES.atomDark,
    [THEME_MODES.coy]: EDITOR_THEMES.coy,
    [THEME_MODES.dracula]: EDITOR_THEMES.dracula,
    [THEME_MODES.funky]: EDITOR_THEMES.funky,
    [THEME_MODES.hopscotch]: EDITOR_THEMES.hopscotch,
    [THEME_MODES.okaidia]: EDITOR_THEMES.okaidia,
    [THEME_MODES.pojoaque]: EDITOR_THEMES.pojoaque,
    [THEME_MODES.prismDark]: EDITOR_THEMES.prismDark,
    [THEME_MODES.prismLight]: EDITOR_THEMES.prismLight,
    [THEME_MODES.solarizedLight]: EDITOR_THEMES.solarizedLight,
    [THEME_MODES.tomorrow]: EDITOR_THEMES.tomorrow,
    [THEME_MODES.twilight]: EDITOR_THEMES.twilight,
    [THEME_MODES.xonokai]: EDITOR_THEMES.xonokai,
  };

  const mappedTheme = directThemeMap[normalizedAppTheme];
  if (mappedTheme) {
    return mappedTheme;
  }

  switch (normalizedAppTheme) {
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
  return DEFAULT_EDITOR_THEME;
};