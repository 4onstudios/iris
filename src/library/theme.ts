/**
 * Professional IDE Theme System with WCAG AA Accessibility
 * Designed for agentic coding assistants
 */

export const THEME_MODES = {
  dark: "dark",
  light: "light",
  oneDark: "one-dark",
  githubDark: "github-dark",
  tokyoNight: "tokyo-night",
  quietLight: "quiet-light",
  atomDark: "atom-dark",
  coy: "coy",
  dracula: "dracula",
  funky: "funky",
  hopscotch: "hopscotch",
  okaidia: "okaidia",
  pojoaque: "pojoaque",
  prismDark: "prism-dark",
  prismLight: "prism-light",
  solarizedLight: "solarized-light",
  tomorrow: "tomorrow",
  twilight: "twilight",
  xonokai: "xonokai",
} as const;

export type ThemeMode = (typeof THEME_MODES)[keyof typeof THEME_MODES];

export const DEFAULT_THEME_MODE: ThemeMode = THEME_MODES.dark;

export const normalizeThemeMode = (mode?: string | null): ThemeMode => {
  const themeModes = Object.values(THEME_MODES) as ThemeMode[];
  if (mode && themeModes.includes(mode as ThemeMode)) {
    return mode as ThemeMode;
  }

  return DEFAULT_THEME_MODE;
};

const hexToRgba = (hex: string, alpha: number) => {
  const sanitized = hex.replace("#", "");
  const normalized =
    sanitized.length === 3
      ? sanitized
          .split("")
          .map((character) => `${character}${character}`)
          .join("")
      : sanitized;

  const red = parseInt(normalized.slice(0, 2), 16);
  const green = parseInt(normalized.slice(2, 4), 16);
  const blue = parseInt(normalized.slice(4, 6), 16);

  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
};

type ThemeBackground = {
  primary: string;
  secondary: string;
  tertiary: string;
  input: string;
  hover: string;
  selected: string;
};

type ThemeText = {
  primary: string;
  secondary: string;
  tertiary: string;
  inverse: string;
};

type ThemeSyntax = {
  keyword: string;
  string: string;
  number: string;
  function: string;
  comment: string;
  variable: string;
  operator: string;
  property: string;
  tag: string;
  attribute: string;
};

type ThemeStatus = {
  error: string;
  warning: string;
  success: string;
  info: string;
};

type ThemeTerminal = {
  background: string;
  headerBackground: string;
  text: string;
  tabText: string;
  tabHover: string;
  border: string;
  command: string;
  error: string;
  success: string;
  system: string;
  prompt: string;
  cursor: string;
  placeholder: string;
  scrollbar: string;
  scrollbarHover: string;
  selection: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
};

type CreateDerivedThemeInput = {
  primary: string;
  primaryHover: string;
  primaryActive: string;
  secondary: string;
  secondaryHover: string;
  bg: ThemeBackground;
  text: ThemeText;
  syntax: ThemeSyntax;
  status: ThemeStatus;
  border: string;
  borderLight: string;
  shadow: string;
  buttonSecondary?: string;
  buttonSecondaryHover?: string;
  terminal?: Partial<ThemeTerminal>;
  diffAlpha?: number;
  selectionAlpha?: number;
};

const createDerivedTheme = ({
  primary,
  primaryHover,
  primaryActive,
  secondary,
  secondaryHover,
  bg,
  text,
  syntax,
  status,
  border,
  borderLight,
  shadow,
  buttonSecondary,
  buttonSecondaryHover,
  terminal = {},
  diffAlpha = 0.12,
  selectionAlpha = 0.28,
}: CreateDerivedThemeInput) => ({
  primary,
  primaryHover,
  primaryActive,
  secondary,
  secondaryHover,
  bg,
  text,
  syntax,
  status,
  diff: {
    added: status.success,
    addedBg: hexToRgba(status.success, diffAlpha),
    removed: status.error,
    removedBg: hexToRgba(status.error, diffAlpha),
    modified: primary,
    modifiedBg: hexToRgba(primary, diffAlpha),
  },
  git: {
    added: `color-mix(in srgb, ${status.success} 78%, ${bg.secondary} 22%)`,
    modified: primary,
    deleted: `color-mix(in srgb, ${status.error} 78%, ${bg.secondary} 22%)`,
  },
  border,
  borderLight,
  shadow,
  button: {
    primary,
    primaryHover,
    secondary: buttonSecondary ?? bg.tertiary,
    secondaryHover: buttonSecondaryHover ?? bg.hover,
  },
  terminal: {
    background: terminal.background ?? bg.secondary,
    headerBackground: terminal.headerBackground ?? bg.tertiary,
    text: terminal.text ?? text.primary,
    tabText: terminal.tabText ?? text.secondary,
    tabHover: terminal.tabHover ?? bg.hover,
    border: terminal.border ?? border,
    command: terminal.command ?? status.success,
    error: terminal.error ?? status.error,
    success: terminal.success ?? status.success,
    system: terminal.system ?? secondary,
    prompt: terminal.prompt ?? primary,
    cursor: terminal.cursor ?? text.primary,
    placeholder: terminal.placeholder ?? text.tertiary,
    scrollbar: terminal.scrollbar ?? border,
    scrollbarHover: terminal.scrollbarHover ?? borderLight,
    selection: terminal.selection ?? hexToRgba(primary, selectionAlpha),
    black: terminal.black ?? bg.primary,
    red: terminal.red ?? status.error,
    green: terminal.green ?? status.success,
    yellow: terminal.yellow ?? syntax.number,
    blue: terminal.blue ?? primary,
    magenta: terminal.magenta ?? secondary,
    cyan: terminal.cyan ?? syntax.property,
    white: terminal.white ?? text.secondary,
    brightBlack: terminal.brightBlack ?? text.tertiary,
    brightRed: terminal.brightRed ?? status.error,
    brightGreen: terminal.brightGreen ?? status.success,
    brightYellow: terminal.brightYellow ?? syntax.number,
    brightBlue: terminal.brightBlue ?? primary,
    brightMagenta: terminal.brightMagenta ?? secondary,
    brightCyan: terminal.brightCyan ?? syntax.tag,
    brightWhite: terminal.brightWhite ?? text.primary,
  },
});

export const themes = {
  dark: {
    // Primary Colors
    primary: "#19D8FF", // Electric cyan accent
    primaryHover: "#08C2E8",
    primaryActive: "#00A9CE",

    // Secondary Colors
    secondary: "#8A7CFF", // Soft violet highlight
    secondaryHover: "#796AEE",

    // Background Colors
    bg: {
      primary: "#0C1118", // Deep graphite base
      secondary: "#111824", // Sidebar/secondary areas
      tertiary: "#172131", // Tertiary areas
      input: "#1E293B", // Input fields
      hover: "#1A2738",
      selected: "#10344A", // Selected state
    },

    // Text Colors
    text: {
      primary: "#F5F8FC", // Main text
      secondary: "#C5D0DD", // Secondary text
      tertiary: "#8FA0B5", // Disabled/tertiary text
      inverse: "#0C1118", // Text on light backgrounds
    },

    // Syntax Highlighting (VS Code inspired)
    syntax: {
      keyword: "#569CD6", // Blue
      string: "#CE9178", // Orange
      number: "#B5CEA8", // Green
      function: "#DCDCAA", // Yellow
      comment: "#6A9955", // Green
      variable: "#9CDCFE", // Light blue
      operator: "#D4D4D4", // White
      property: "#9CDCFE", // Light blue
      tag: "#569CD6", // Blue
      attribute: "#9CDCFE", // Light blue
    },

    // Status Colors (WCAG AA)
    status: {
      error: "#D06A7B", // Soft rose
      warning: "#CCA700", // Orange
      success: "#5FAFA7", // Teal
      info: "#3B8EEA", // Blue
    },

    // Code Diff Colors
    diff: {
      added: "#5FAFA7", // Teal
      addedBg: "rgba(95, 175, 167, 0.12)",
      removed: "#D06A7B", // Soft rose
      removedBg: "rgba(208, 106, 123, 0.12)",
      modified: "#569CD6", // Blue
      modifiedBg: "rgba(86, 156, 214, 0.12)",
    },

    // Git Gutter Colors (Sublime Text style)
    git: {
      added: "color-mix(in srgb, #5FAFA7 78%, #111824 22%)", // Softer teal bar for new lines
      modified: "#569CD6", // Blue bar for modified lines
      deleted: "color-mix(in srgb, #D06A7B 78%, #111824 22%)", // Softer rose bar for deleted lines
    },

    // UI Elements
    border: "#243245",
    borderLight: "#2D3A4B",
    shadow: "rgba(0, 0, 0, 0.4)",

    // Button Colors
    button: {
      primary: "#19D8FF",
      primaryHover: "#08C2E8",
      secondary: "#1E293B",
      secondaryHover: "#2A3A52",
    },

    terminal: {
      background: "#111824",
      headerBackground: "#172131",
      text: "#F5F8FC",
      tabText: "#B0B7C3",
      tabHover: "#1A2738",
      border: "#243245",
      command: "#4EC9B0",
      error: "#F48771",
      success: "#89D185",
      system: "#C586C0",
      prompt: "#19D8FF",
      cursor: "#FFFFFF",
      placeholder: "#8B949E",
      scrollbar: "#5A6069",
      scrollbarHover: "#737B87",
      selection: "rgba(38, 79, 120, 0.65)",
      black: "#000000",
      red: "#CD3131",
      green: "#0DBC79",
      yellow: "#E5E510",
      blue: "#2472C8",
      magenta: "#BC3FBC",
      cyan: "#11A8CD",
      white: "#E5E5E5",
      brightBlack: "#666666",
      brightRed: "#F14C4C",
      brightGreen: "#23D18B",
      brightYellow: "#F5F543",
      brightBlue: "#3B8EEA",
      brightMagenta: "#D670D6",
      brightCyan: "#29B8DB",
      brightWhite: "#E5E5E5",
    },
  },

  light: {
    // Primary Colors
    primary: "#007FA2", // Cyan-balanced for light backgrounds
    primaryHover: "#006B89",
    primaryActive: "#005970",

    // Secondary Colors
    secondary: "#7B68EE", // Soft violet highlight
    secondaryHover: "#6857D2",

    // Background Colors
    bg: {
      primary: "#FFFFFF", // Main background
      secondary: "#F3F3F3", // Sidebar/secondary areas
      tertiary: "#EBEBEB", // Tertiary areas
      input: "#FFFFFF", // Input fields
      hover: "#F0F0F0",
      selected: "#E3F2FD", // Selected state
    },

    // Text Colors
    text: {
      primary: "#1E1E1E", // Main text (WCAG AAA)
      secondary: "#424242", // Secondary text
      tertiary: "#757575", // Disabled/tertiary text
      inverse: "#FFFFFF", // Text on dark backgrounds
    },

    // Syntax Highlighting (VS Code Light inspired)
    syntax: {
      keyword: "#0000FF", // Blue
      string: "#A31515", // Red
      number: "#098658", // Green
      function: "#795E26", // Brown
      comment: "#008000", // Green
      variable: "#001080", // Dark blue
      operator: "#000000", // Black
      property: "#001080", // Dark blue
      tag: "#800000", // Dark red
      attribute: "#0000FF", // Blue
    },

    // Status Colors (WCAG AA)
    status: {
      error: "#C96477", // Soft rose
      warning: "#FFB900", // Orange
      success: "#2E8B7E", // Teal
      info: "#0078D4", // Blue
    },

    // Code Diff Colors
    diff: {
      added: "#2E8B7E", // Teal
      addedBg: "rgba(46, 139, 126, 0.09)",
      removed: "#C96477", // Soft rose
      removedBg: "rgba(201, 100, 119, 0.09)",
      modified: "#0078D4", // Blue
      modifiedBg: "rgba(0, 120, 212, 0.09)",
    },

    // Git Gutter Colors (Sublime Text style)
    git: {
      added: "color-mix(in srgb, #2E8B7E 78%, #F3F3F3 22%)", // Softer teal bar for new lines
      modified: "#0078D4", // Blue bar for modified lines
      deleted: "color-mix(in srgb, #C96477 78%, #F3F3F3 22%)", // Softer rose bar for deleted lines
    },

    // UI Elements
    border: "#D0D0D0",
    borderLight: "#E8E8E8",
    shadow: "rgba(0, 0, 0, 0.1)",

    // Button Colors
    button: {
      primary: "#007FA2",
      primaryHover: "#006B89",
      secondary: "#F3F3F3",
      secondaryHover: "#EBEBEB",
    },

    terminal: {
      background: "#F3F3F3",
      headerBackground: "#EBEBEB",
      text: "#1E1E1E",
      tabText: "#5A5A5A",
      tabHover: "#E0E0E0",
      border: "#D0D0D0",
      command: "#0070C1",
      error: "#CD3131",
      success: "#16825D",
      system: "#AF00DB",
      prompt: "#0451A5",
      cursor: "#1E1E1E",
      placeholder: "#999999",
      scrollbar: "#D0D0D0",
      scrollbarHover: "#B0B0B0",
      selection: "rgba(173, 214, 255, 0.5)",
      black: "#000000",
      red: "#CD3131",
      green: "#16825D",
      yellow: "#795E26",
      blue: "#0451A5",
      magenta: "#AF00DB",
      cyan: "#0070C1",
      white: "#555555",
      brightBlack: "#666666",
      brightRed: "#CD3131",
      brightGreen: "#16825D",
      brightYellow: "#795E26",
      brightBlue: "#0451A5",
      brightMagenta: "#AF00DB",
      brightCyan: "#0070C1",
      brightWhite: "#000000",
    },
  },

  [THEME_MODES.oneDark]: {
    primary: "#61AFEF",
    primaryHover: "#4FA3EA",
    primaryActive: "#3D8FD4",

    secondary: "#C678DD",
    secondaryHover: "#B86BD1",

    bg: {
      primary: "#282C34",
      secondary: "#21252B",
      tertiary: "#2C313C",
      input: "#1E2228",
      hover: "#303641",
      selected: "#2F3744",
    },

    text: {
      primary: "#ABB2BF",
      secondary: "#9DA5B4",
      tertiary: "#5C6370",
      inverse: "#1E2228",
    },

    syntax: {
      keyword: "#C678DD",
      string: "#98C379",
      number: "#D19A66",
      function: "#61AFEF",
      comment: "#5C6370",
      variable: "#E06C75",
      operator: "#ABB2BF",
      property: "#56B6C2",
      tag: "#E06C75",
      attribute: "#D19A66",
    },

    status: {
      error: "#E06C75",
      warning: "#E5C07B",
      success: "#98C379",
      info: "#56B6C2",
    },

    diff: {
      added: "#98C379",
      addedBg: "rgba(152, 195, 121, 0.16)",
      removed: "#E06C75",
      removedBg: "rgba(224, 108, 117, 0.16)",
      modified: "#61AFEF",
      modifiedBg: "rgba(97, 175, 239, 0.16)",
    },

    git: {
      added: "#98C379",
      modified: "#61AFEF",
      deleted: "#E06C75",
    },

    border: "#3B4048",
    borderLight: "#4B5263",
    shadow: "rgba(0, 0, 0, 0.45)",

    button: {
      primary: "#61AFEF",
      primaryHover: "#4FA3EA",
      secondary: "#2C313C",
      secondaryHover: "#353B45",
    },

    terminal: {
      background: "#21252B",
      headerBackground: "#1B1F24",
      text: "#ABB2BF",
      tabText: "#7F848E",
      tabHover: "#2C313A",
      border: "#3B4048",
      command: "#98C379",
      error: "#E06C75",
      success: "#98C379",
      system: "#C678DD",
      prompt: "#61AFEF",
      cursor: "#ABB2BF",
      placeholder: "#5C6370",
      scrollbar: "#3A404A",
      scrollbarHover: "#4B5263",
      selection: "rgba(82, 139, 255, 0.32)",
      black: "#282C34",
      red: "#E06C75",
      green: "#98C379",
      yellow: "#E5C07B",
      blue: "#61AFEF",
      magenta: "#C678DD",
      cyan: "#56B6C2",
      white: "#ABB2BF",
      brightBlack: "#5C6370",
      brightRed: "#E06C75",
      brightGreen: "#98C379",
      brightYellow: "#D19A66",
      brightBlue: "#61AFEF",
      brightMagenta: "#C678DD",
      brightCyan: "#56B6C2",
      brightWhite: "#FFFFFF",
    },
  },

  [THEME_MODES.githubDark]: {
    primary: "#2F81F7",
    primaryHover: "#1F6FEB",
    primaryActive: "#1158C7",

    secondary: "#A371F7",
    secondaryHover: "#8B5CF6",

    bg: {
      primary: "#0D1117",
      secondary: "#161B22",
      tertiary: "#21262D",
      input: "#0D1117",
      hover: "#1F242D",
      selected: "#1F2937",
    },

    text: {
      primary: "#E6EDF3",
      secondary: "#8B949E",
      tertiary: "#6E7681",
      inverse: "#0D1117",
    },

    syntax: {
      keyword: "#FF7B72",
      string: "#A5D6FF",
      number: "#79C0FF",
      function: "#D2A8FF",
      comment: "#8B949E",
      variable: "#FFA657",
      operator: "#E6EDF3",
      property: "#79C0FF",
      tag: "#7EE787",
      attribute: "#D2A8FF",
    },

    status: {
      error: "#FF7B72",
      warning: "#D29922",
      success: "#3FB950",
      info: "#58A6FF",
    },

    diff: {
      added: "#3FB950",
      addedBg: "rgba(63, 185, 80, 0.16)",
      removed: "#FF7B72",
      removedBg: "rgba(255, 123, 114, 0.16)",
      modified: "#58A6FF",
      modifiedBg: "rgba(88, 166, 255, 0.16)",
    },

    git: {
      added: "#3FB950",
      modified: "#58A6FF",
      deleted: "#FF7B72",
    },

    border: "#30363D",
    borderLight: "#484F58",
    shadow: "rgba(1, 4, 9, 0.55)",

    button: {
      primary: "#2F81F7",
      primaryHover: "#1F6FEB",
      secondary: "#21262D",
      secondaryHover: "#30363D",
    },

    terminal: {
      background: "#0D1117",
      headerBackground: "#161B22",
      text: "#C9D1D9",
      tabText: "#8B949E",
      tabHover: "#21262D",
      border: "#30363D",
      command: "#7EE787",
      error: "#FF7B72",
      success: "#3FB950",
      system: "#D2A8FF",
      prompt: "#58A6FF",
      cursor: "#C9D1D9",
      placeholder: "#6E7681",
      scrollbar: "#30363D",
      scrollbarHover: "#484F58",
      selection: "rgba(56, 139, 253, 0.28)",
      black: "#0D1117",
      red: "#FF7B72",
      green: "#3FB950",
      yellow: "#D29922",
      blue: "#58A6FF",
      magenta: "#BC8CFF",
      cyan: "#39C5CF",
      white: "#B1BAC4",
      brightBlack: "#6E7681",
      brightRed: "#FFA198",
      brightGreen: "#56D364",
      brightYellow: "#E3B341",
      brightBlue: "#79C0FF",
      brightMagenta: "#D2A8FF",
      brightCyan: "#56D4DD",
      brightWhite: "#F0F6FC",
    },
  },

  [THEME_MODES.tokyoNight]: {
    primary: "#7AA2F7",
    primaryHover: "#6C95EA",
    primaryActive: "#5D85D8",

    secondary: "#BB9AF7",
    secondaryHover: "#A98AE0",

    bg: {
      primary: "#1A1B26",
      secondary: "#16161E",
      tertiary: "#24283B",
      input: "#1F2335",
      hover: "#292E42",
      selected: "#283457",
    },

    text: {
      primary: "#C0CAF5",
      secondary: "#A9B1D6",
      tertiary: "#565F89",
      inverse: "#16161E",
    },

    syntax: {
      keyword: "#BB9AF7",
      string: "#9ECE6A",
      number: "#FF9E64",
      function: "#7AA2F7",
      comment: "#565F89",
      variable: "#F7768E",
      operator: "#C0CAF5",
      property: "#73DACA",
      tag: "#7DCFFF",
      attribute: "#E0AF68",
    },

    status: {
      error: "#F7768E",
      warning: "#E0AF68",
      success: "#9ECE6A",
      info: "#7DCFFF",
    },

    diff: {
      added: "#9ECE6A",
      addedBg: "rgba(158, 206, 106, 0.16)",
      removed: "#F7768E",
      removedBg: "rgba(247, 118, 142, 0.16)",
      modified: "#7AA2F7",
      modifiedBg: "rgba(122, 162, 247, 0.16)",
    },

    git: {
      added: "#9ECE6A",
      modified: "#7AA2F7",
      deleted: "#F7768E",
    },

    border: "#2F3549",
    borderLight: "#414868",
    shadow: "rgba(0, 0, 0, 0.5)",

    button: {
      primary: "#7AA2F7",
      primaryHover: "#6C95EA",
      secondary: "#24283B",
      secondaryHover: "#2F3549",
    },

    terminal: {
      background: "#16161E",
      headerBackground: "#1A1B26",
      text: "#C0CAF5",
      tabText: "#7A82A7",
      tabHover: "#24283B",
      border: "#2F3549",
      command: "#9ECE6A",
      error: "#F7768E",
      success: "#9ECE6A",
      system: "#BB9AF7",
      prompt: "#7AA2F7",
      cursor: "#C0CAF5",
      placeholder: "#565F89",
      scrollbar: "#2F3549",
      scrollbarHover: "#414868",
      selection: "rgba(122, 162, 247, 0.28)",
      black: "#15161E",
      red: "#F7768E",
      green: "#9ECE6A",
      yellow: "#E0AF68",
      blue: "#7AA2F7",
      magenta: "#BB9AF7",
      cyan: "#7DCFFF",
      white: "#A9B1D6",
      brightBlack: "#414868",
      brightRed: "#F7768E",
      brightGreen: "#9ECE6A",
      brightYellow: "#E0AF68",
      brightBlue: "#7AA2F7",
      brightMagenta: "#BB9AF7",
      brightCyan: "#7DCFFF",
      brightWhite: "#C0CAF5",
    },
  },

  [THEME_MODES.quietLight]: {
    primary: "#2563EB",
    primaryHover: "#1D4ED8",
    primaryActive: "#1E40AF",

    secondary: "#7C3AED",
    secondaryHover: "#6D28D9",

    bg: {
      primary: "#FAFAF7",
      secondary: "#F1EFEA",
      tertiary: "#E7E2DA",
      input: "#FFFFFF",
      hover: "#ECE7DF",
      selected: "#DCE8F8",
    },

    text: {
      primary: "#1F2937",
      secondary: "#4B5563",
      tertiary: "#6B7280",
      inverse: "#FFFFFF",
    },

    syntax: {
      keyword: "#7C3AED",
      string: "#047857",
      number: "#B45309",
      function: "#1D4ED8",
      comment: "#6B7280",
      variable: "#BE123C",
      operator: "#1F2937",
      property: "#0F766E",
      tag: "#1D4ED8",
      attribute: "#B45309",
    },

    status: {
      error: "#DC2626",
      warning: "#B45309",
      success: "#047857",
      info: "#2563EB",
    },

    diff: {
      added: "#047857",
      addedBg: "rgba(4, 120, 87, 0.1)",
      removed: "#DC2626",
      removedBg: "rgba(220, 38, 38, 0.1)",
      modified: "#2563EB",
      modifiedBg: "rgba(37, 99, 235, 0.1)",
    },

    git: {
      added: "#047857",
      modified: "#2563EB",
      deleted: "#DC2626",
    },

    border: "#D6D3D1",
    borderLight: "#E7E5E4",
    shadow: "rgba(15, 23, 42, 0.08)",

    button: {
      primary: "#2563EB",
      primaryHover: "#1D4ED8",
      secondary: "#F1EFEA",
      secondaryHover: "#E7E2DA",
    },

    terminal: {
      background: "#F7F5F1",
      headerBackground: "#ECE7DF",
      text: "#1F2937",
      tabText: "#6B7280",
      tabHover: "#E7E2DA",
      border: "#D6D3D1",
      command: "#047857",
      error: "#DC2626",
      success: "#047857",
      system: "#7C3AED",
      prompt: "#2563EB",
      cursor: "#1F2937",
      placeholder: "#9CA3AF",
      scrollbar: "#D6D3D1",
      scrollbarHover: "#BFB8AE",
      selection: "rgba(37, 99, 235, 0.18)",
      black: "#111827",
      red: "#DC2626",
      green: "#047857",
      yellow: "#B45309",
      blue: "#2563EB",
      magenta: "#7C3AED",
      cyan: "#0F766E",
      white: "#4B5563",
      brightBlack: "#6B7280",
      brightRed: "#EF4444",
      brightGreen: "#059669",
      brightYellow: "#D97706",
      brightBlue: "#3B82F6",
      brightMagenta: "#8B5CF6",
      brightCyan: "#14B8A6",
      brightWhite: "#111827",
    },
  },

  [THEME_MODES.atomDark]: createDerivedTheme({
    primary: "#61AFEF",
    primaryHover: "#4FA3EA",
    primaryActive: "#3D8FD4",
    secondary: "#C678DD",
    secondaryHover: "#B86BD1",
    bg: {
      primary: "#1F242B",
      secondary: "#282C34",
      tertiary: "#2F3640",
      input: "#22272E",
      hover: "#303641",
      selected: "#314055",
    },
    text: {
      primary: "#ABB2BF",
      secondary: "#9DA5B4",
      tertiary: "#5C6370",
      inverse: "#11151A",
    },
    syntax: {
      keyword: "#C678DD",
      string: "#98C379",
      number: "#D19A66",
      function: "#61AFEF",
      comment: "#5C6370",
      variable: "#E06C75",
      operator: "#ABB2BF",
      property: "#56B6C2",
      tag: "#E06C75",
      attribute: "#D19A66",
    },
    status: {
      error: "#E06C75",
      warning: "#E5C07B",
      success: "#98C379",
      info: "#56B6C2",
    },
    border: "#3B4048",
    borderLight: "#4B5263",
    shadow: "rgba(0, 0, 0, 0.45)",
    buttonSecondary: "#2C313C",
    buttonSecondaryHover: "#353B45",
    terminal: {
      background: "#21252B",
      headerBackground: "#1B1F24",
      tabHover: "#2C313A",
      selection: "rgba(82, 139, 255, 0.32)",
    },
  }),

  [THEME_MODES.coy]: createDerivedTheme({
    primary: "#3F77BF",
    primaryHover: "#3569AB",
    primaryActive: "#2B5893",
    secondary: "#9A6FD1",
    secondaryHover: "#8B61C3",
    bg: {
      primary: "#FFFDF8",
      secondary: "#F4F1EA",
      tertiary: "#EDE7DD",
      input: "#FFFFFF",
      hover: "#EEE8DE",
      selected: "#E3EEF9",
    },
    text: {
      primary: "#2A211C",
      secondary: "#5B5148",
      tertiary: "#8B8179",
      inverse: "#FFFFFF",
    },
    syntax: {
      keyword: "#07A",
      string: "#690",
      number: "#905",
      function: "#3F77BF",
      comment: "#A67F59",
      variable: "#C92C2C",
      operator: "#2A211C",
      property: "#905",
      tag: "#905",
      attribute: "#690",
    },
    status: {
      error: "#C92C2C",
      warning: "#B7791F",
      success: "#2F855A",
      info: "#3F77BF",
    },
    border: "#DED7CB",
    borderLight: "#EEE8DE",
    shadow: "rgba(87, 72, 58, 0.10)",
    buttonSecondary: "#F4F1EA",
    buttonSecondaryHover: "#EDE7DD",
    terminal: {
      background: "#F8F4EC",
      headerBackground: "#EDE7DD",
      tabHover: "#E8E1D5",
      selection: "rgba(63, 119, 191, 0.16)",
    },
    diffAlpha: 0.10,
    selectionAlpha: 0.18,
  }),

  [THEME_MODES.dracula]: createDerivedTheme({
    primary: "#BD93F9",
    primaryHover: "#AF82F8",
    primaryActive: "#9D70F3",
    secondary: "#FF79C6",
    secondaryHover: "#F665B7",
    bg: {
      primary: "#282A36",
      secondary: "#21222C",
      tertiary: "#343746",
      input: "#303241",
      hover: "#3A3D4F",
      selected: "#44475A",
    },
    text: {
      primary: "#F8F8F2",
      secondary: "#DADCE7",
      tertiary: "#8A90B8",
      inverse: "#1F2029",
    },
    syntax: {
      keyword: "#FF79C6",
      string: "#F1FA8C",
      number: "#BD93F9",
      function: "#50FA7B",
      comment: "#6272A4",
      variable: "#F8F8F2",
      operator: "#FF79C6",
      property: "#8BE9FD",
      tag: "#FF79C6",
      attribute: "#50FA7B",
    },
    status: {
      error: "#FF5555",
      warning: "#FFB86C",
      success: "#50FA7B",
      info: "#8BE9FD",
    },
    border: "#44475A",
    borderLight: "#5B5F77",
    shadow: "rgba(0, 0, 0, 0.5)",
    buttonSecondary: "#343746",
    buttonSecondaryHover: "#3A3D4F",
    terminal: {
      background: "#21222C",
      headerBackground: "#191A21",
      text: "#E8E8E2",
      tabText: "#A8AED0",
      tabHover: "#343746",
      selection: "rgba(189, 147, 249, 0.28)",
    },
  }),

  [THEME_MODES.funky]: createDerivedTheme({
    primary: "#66D9EF",
    primaryHover: "#57CCE4",
    primaryActive: "#45B9D2",
    secondary: "#F92672",
    secondaryHover: "#E81F67",
    bg: {
      primary: "#272822",
      secondary: "#1F201C",
      tertiary: "#30312B",
      input: "#2C2D27",
      hover: "#34352F",
      selected: "#49483E",
    },
    text: {
      primary: "#F8F8F2",
      secondary: "#CFCFC2",
      tertiary: "#75715E",
      inverse: "#1A1B17",
    },
    syntax: {
      keyword: "#F92672",
      string: "#E6DB74",
      number: "#AE81FF",
      function: "#A6E22E",
      comment: "#75715E",
      variable: "#FD971F",
      operator: "#F8F8F2",
      property: "#66D9EF",
      tag: "#F92672",
      attribute: "#A6E22E",
    },
    status: {
      error: "#F92672",
      warning: "#FD971F",
      success: "#A6E22E",
      info: "#66D9EF",
    },
    border: "#49483E",
    borderLight: "#5A594D",
    shadow: "rgba(0, 0, 0, 0.48)",
    buttonSecondary: "#30312B",
    buttonSecondaryHover: "#3A3B34",
    terminal: {
      background: "#1F201C",
      headerBackground: "#191A17",
      tabHover: "#30312B",
      selection: "rgba(102, 217, 239, 0.22)",
    },
  }),

  [THEME_MODES.hopscotch]: createDerivedTheme({
    primary: "#1290BF",
    primaryHover: "#0F81AC",
    primaryActive: "#0B708F",
    secondary: "#C85E7C",
    secondaryHover: "#B55370",
    bg: {
      primary: "#322931",
      secondary: "#2A2139",
      tertiary: "#433B4D",
      input: "#3B3344",
      hover: "#4A4255",
      selected: "#5A5166",
    },
    text: {
      primary: "#D5D3DD",
      secondary: "#B9B5C2",
      tertiary: "#7C7A86",
      inverse: "#221B28",
    },
    syntax: {
      keyword: "#C85E7C",
      string: "#8FC13E",
      number: "#FDCC59",
      function: "#1290BF",
      comment: "#797379",
      variable: "#FD8B19",
      operator: "#D5D3DD",
      property: "#149B93",
      tag: "#DD464C",
      attribute: "#8FC13E",
    },
    status: {
      error: "#DD464C",
      warning: "#FD8B19",
      success: "#8FC13E",
      info: "#1290BF",
    },
    border: "#5A5166",
    borderLight: "#726985",
    shadow: "rgba(0, 0, 0, 0.42)",
    buttonSecondary: "#433B4D",
    buttonSecondaryHover: "#4A4255",
    terminal: {
      background: "#2A2139",
      headerBackground: "#241C31",
      tabHover: "#433B4D",
      selection: "rgba(18, 144, 191, 0.24)",
    },
  }),

  [THEME_MODES.okaidia]: createDerivedTheme({
    primary: "#66D9EF",
    primaryHover: "#57CCE4",
    primaryActive: "#48BAD4",
    secondary: "#F92672",
    secondaryHover: "#E81F67",
    bg: {
      primary: "#272822",
      secondary: "#1F201C",
      tertiary: "#30312B",
      input: "#2C2D27",
      hover: "#34352F",
      selected: "#49483E",
    },
    text: {
      primary: "#F8F8F2",
      secondary: "#CFCFC2",
      tertiary: "#75715E",
      inverse: "#1A1B17",
    },
    syntax: {
      keyword: "#F92672",
      string: "#A6E22E",
      number: "#AE81FF",
      function: "#66D9EF",
      comment: "#75715E",
      variable: "#F8F8F2",
      operator: "#F8F8F2",
      property: "#A6E22E",
      tag: "#F92672",
      attribute: "#FD971F",
    },
    status: {
      error: "#F92672",
      warning: "#FD971F",
      success: "#A6E22E",
      info: "#66D9EF",
    },
    border: "#49483E",
    borderLight: "#5A594D",
    shadow: "rgba(0, 0, 0, 0.48)",
    buttonSecondary: "#30312B",
    buttonSecondaryHover: "#3A3B34",
    terminal: {
      background: "#1F201C",
      headerBackground: "#191A17",
      tabHover: "#30312B",
      selection: "rgba(102, 217, 239, 0.22)",
    },
  }),

  [THEME_MODES.pojoaque]: createDerivedTheme({
    primary: "#468966",
    primaryHover: "#3E7C5D",
    primaryActive: "#356B51",
    secondary: "#FFB03B",
    secondaryHover: "#EEA432",
    bg: {
      primary: "#181914",
      secondary: "#2A221A",
      tertiary: "#3B3025",
      input: "#251E17",
      hover: "#433629",
      selected: "#5B4632",
    },
    text: {
      primary: "#E0D9C7",
      secondary: "#C5B9A2",
      tertiary: "#8F7B5C",
      inverse: "#1A1712",
    },
    syntax: {
      keyword: "#B64926",
      string: "#468966",
      number: "#FFB03B",
      function: "#FFB03B",
      comment: "#8F7B5C",
      variable: "#FFB03B",
      operator: "#E0D9C7",
      property: "#468966",
      tag: "#B64926",
      attribute: "#468966",
    },
    status: {
      error: "#B64926",
      warning: "#FFB03B",
      success: "#468966",
      info: "#468966",
    },
    border: "#5B4632",
    borderLight: "#6A543E",
    shadow: "rgba(0, 0, 0, 0.5)",
    buttonSecondary: "#3B3025",
    buttonSecondaryHover: "#4A3A2C",
    terminal: {
      background: "#241D16",
      headerBackground: "#1D1712",
      text: "#E6DCC9",
      tabText: "#BDA98C",
      tabHover: "#3B3025",
      selection: "rgba(70, 137, 102, 0.22)",
    },
  }),

  [THEME_MODES.prismDark]: createDerivedTheme({
    primary: "#6699CC",
    primaryHover: "#5C8DB8",
    primaryActive: "#507CA1",
    secondary: "#CC99CD",
    secondaryHover: "#C08BC1",
    bg: {
      primary: "#2D2D2D",
      secondary: "#252526",
      tertiary: "#3A3A3A",
      input: "#333333",
      hover: "#3A3A3A",
      selected: "#454545",
    },
    text: {
      primary: "#CCCCCC",
      secondary: "#A8A8A8",
      tertiary: "#777777",
      inverse: "#1E1E1E",
    },
    syntax: {
      keyword: "#CC99CD",
      string: "#7EC699",
      number: "#F08D49",
      function: "#6699CC",
      comment: "#999999",
      variable: "#F2777A",
      operator: "#CCCCCC",
      property: "#F8C555",
      tag: "#F2777A",
      attribute: "#6699CC",
    },
    status: {
      error: "#F2777A",
      warning: "#F8C555",
      success: "#7EC699",
      info: "#6699CC",
    },
    border: "#4A4A4A",
    borderLight: "#5A5A5A",
    shadow: "rgba(0, 0, 0, 0.45)",
    buttonSecondary: "#3A3A3A",
    buttonSecondaryHover: "#444444",
    terminal: {
      background: "#252526",
      headerBackground: "#202021",
      tabHover: "#333333",
      selection: "rgba(102, 153, 204, 0.24)",
    },
  }),

  [THEME_MODES.prismLight]: createDerivedTheme({
    primary: "#3B82F6",
    primaryHover: "#2563EB",
    primaryActive: "#1D4ED8",
    secondary: "#A855F7",
    secondaryHover: "#9333EA",
    bg: {
      primary: "#F5F2F0",
      secondary: "#ECE8E3",
      tertiary: "#E2DDD8",
      input: "#FFFFFF",
      hover: "#EAE4DE",
      selected: "#DDEAFB",
    },
    text: {
      primary: "#2D2D2D",
      secondary: "#57534E",
      tertiary: "#78716C",
      inverse: "#FFFFFF",
    },
    syntax: {
      keyword: "#07A",
      string: "#690",
      number: "#905",
      function: "#3B82F6",
      comment: "#708090",
      variable: "#DD4A68",
      operator: "#2D2D2D",
      property: "#905",
      tag: "#905",
      attribute: "#690",
    },
    status: {
      error: "#DD4A68",
      warning: "#B7791F",
      success: "#2F855A",
      info: "#3B82F6",
    },
    border: "#D6D3D1",
    borderLight: "#E7E5E4",
    shadow: "rgba(0, 0, 0, 0.08)",
    buttonSecondary: "#ECE8E3",
    buttonSecondaryHover: "#E2DDD8",
    terminal: {
      background: "#F1ECE7",
      headerBackground: "#E2DDD8",
      tabHover: "#DDD7D0",
      selection: "rgba(59, 130, 246, 0.16)",
    },
    diffAlpha: 0.10,
    selectionAlpha: 0.18,
  }),

  [THEME_MODES.solarizedLight]: createDerivedTheme({
    primary: "#268BD2",
    primaryHover: "#2078B7",
    primaryActive: "#186597",
    secondary: "#6C71C4",
    secondaryHover: "#5B61B5",
    bg: {
      primary: "#FDF6E3",
      secondary: "#F5EFD9",
      tertiary: "#EEE8D5",
      input: "#FFFBF0",
      hover: "#EEE8D5",
      selected: "#E0EDFA",
    },
    text: {
      primary: "#586E75",
      secondary: "#586E75",
      tertiary: "#93A1A1",
      inverse: "#FFFFFF",
    },
    syntax: {
      keyword: "#859900",
      string: "#2AA198",
      number: "#D33682",
      function: "#268BD2",
      comment: "#93A1A1",
      variable: "#CB4B16",
      operator: "#657B83",
      property: "#B58900",
      tag: "#268BD2",
      attribute: "#859900",
    },
    status: {
      error: "#DC322F",
      warning: "#B58900",
      success: "#859900",
      info: "#268BD2",
    },
    border: "#D5CCB6",
    borderLight: "#EEE8D5",
    shadow: "rgba(101, 123, 131, 0.10)",
    buttonSecondary: "#F5EFD9",
    buttonSecondaryHover: "#EEE8D5",
    terminal: {
      background: "#F8F1DE",
      headerBackground: "#EEE8D5",
      text: "#586E75",
      tabText: "#7A8F95",
      tabHover: "#E7DFC9",
      selection: "rgba(38, 139, 210, 0.16)",
    },
    diffAlpha: 0.10,
    selectionAlpha: 0.18,
  }),

  [THEME_MODES.tomorrow]: createDerivedTheme({
    primary: "#4271AE",
    primaryHover: "#376196",
    primaryActive: "#2E517E",
    secondary: "#8959A8",
    secondaryHover: "#784C94",
    bg: {
      primary: "#FFFFFF",
      secondary: "#F5F5F5",
      tertiary: "#EDEDED",
      input: "#FFFFFF",
      hover: "#EFEFEF",
      selected: "#E2ECF8",
    },
    text: {
      primary: "#4D4D4C",
      secondary: "#696969",
      tertiary: "#8E908C",
      inverse: "#FFFFFF",
    },
    syntax: {
      keyword: "#8959A8",
      string: "#718C00",
      number: "#F5871F",
      function: "#4271AE",
      comment: "#8E908C",
      variable: "#C82829",
      operator: "#4D4D4C",
      property: "#3E999F",
      tag: "#4271AE",
      attribute: "#EAB700",
    },
    status: {
      error: "#C82829",
      warning: "#EAB700",
      success: "#718C00",
      info: "#4271AE",
    },
    border: "#D6D6D6",
    borderLight: "#EDEDED",
    shadow: "rgba(0, 0, 0, 0.08)",
    buttonSecondary: "#F5F5F5",
    buttonSecondaryHover: "#EDEDED",
    terminal: {
      background: "#F7F7F7",
      headerBackground: "#EDEDED",
      tabHover: "#E7E7E7",
      selection: "rgba(66, 113, 174, 0.16)",
    },
    diffAlpha: 0.10,
    selectionAlpha: 0.18,
  }),

  [THEME_MODES.twilight]: createDerivedTheme({
    primary: "#7587A6",
    primaryHover: "#677994",
    primaryActive: "#586A83",
    secondary: "#9B859D",
    secondaryHover: "#8C748F",
    bg: {
      primary: "#141414",
      secondary: "#1F1F1F",
      tertiary: "#2D2D2D",
      input: "#232323",
      hover: "#333333",
      selected: "#403F53",
    },
    text: {
      primary: "#F8F8F8",
      secondary: "#C7C7C7",
      tertiary: "#8A8A8A",
      inverse: "#121212",
    },
    syntax: {
      keyword: "#CDA869",
      string: "#8F9D6A",
      number: "#CF6A4C",
      function: "#9B703F",
      comment: "#5F5A60",
      variable: "#7587A6",
      operator: "#F8F8F8",
      property: "#9B859D",
      tag: "#AC885B",
      attribute: "#E0C589",
    },
    status: {
      error: "#CF6A4C",
      warning: "#E0C589",
      success: "#8F9D6A",
      info: "#7587A6",
    },
    border: "#3A3A3A",
    borderLight: "#4A4A4A",
    shadow: "rgba(0, 0, 0, 0.52)",
    buttonSecondary: "#2D2D2D",
    buttonSecondaryHover: "#383838",
    terminal: {
      background: "#1A1A1A",
      headerBackground: "#151515",
      tabHover: "#2D2D2D",
      selection: "rgba(117, 135, 166, 0.22)",
    },
  }),

  [THEME_MODES.xonokai]: createDerivedTheme({
    primary: "#66D9EF",
    primaryHover: "#57CCE4",
    primaryActive: "#48BAD4",
    secondary: "#F92672",
    secondaryHover: "#E81F67",
    bg: {
      primary: "#2A2A2A",
      secondary: "#1F1F1F",
      tertiary: "#343434",
      input: "#262626",
      hover: "#383838",
      selected: "#49483E",
    },
    text: {
      primary: "#F8F8F2",
      secondary: "#D0D0C8",
      tertiary: "#75715E",
      inverse: "#171717",
    },
    syntax: {
      keyword: "#F92672",
      string: "#E6DB74",
      number: "#AE81FF",
      function: "#A6E22E",
      comment: "#75715E",
      variable: "#FD971F",
      operator: "#F8F8F2",
      property: "#66D9EF",
      tag: "#F92672",
      attribute: "#A6E22E",
    },
    status: {
      error: "#F92672",
      warning: "#FD971F",
      success: "#A6E22E",
      info: "#66D9EF",
    },
    border: "#49483E",
    borderLight: "#5A594D",
    shadow: "rgba(0, 0, 0, 0.5)",
    buttonSecondary: "#343434",
    buttonSecondaryHover: "#3D3D3D",
    terminal: {
      background: "#1F1F1F",
      headerBackground: "#181818",
      tabHover: "#343434",
      selection: "rgba(102, 217, 239, 0.22)",
    },
  }),
};

export const getTheme = (mode: string = DEFAULT_THEME_MODE) => {
  return themes[normalizeThemeMode(mode)] || themes.dark;
};

const LIGHT_THEME_MODES = new Set<string>([
  THEME_MODES.light,
  THEME_MODES.quietLight,
  THEME_MODES.prismLight,
  THEME_MODES.coy,
  THEME_MODES.solarizedLight,
  THEME_MODES.tomorrow,
]);

const getDeclarationSyntaxColor = (mode: string, theme: ReturnType<typeof getTheme>) => {
  const normalizedMode = normalizeThemeMode(mode);

  if (LIGHT_THEME_MODES.has(normalizedMode)) {
    return `color-mix(in srgb, ${theme.syntax.function} 72%, ${theme.primary} 28%)`;
  }

  if (normalizedMode === THEME_MODES.dark) {
    return `color-mix(in srgb, ${theme.syntax.function} 20%, #FFD54A 80%)`;
  }

  return `color-mix(in srgb, ${theme.syntax.function} 70%, ${theme.secondary} 30%)`;
};

/**
 * CSS Variables setup for theme
 * Apply to root element to enable theme switching
 */
export const getCSSVariables = (mode: string = DEFAULT_THEME_MODE) => {
  const theme = getTheme(mode);
  const declarationSyntaxColor = getDeclarationSyntaxColor(mode, theme);
  const normalizedMode = normalizeThemeMode(mode);
  const isLightMode = LIGHT_THEME_MODES.has(normalizedMode);
  const titlebarChromeHover = isLightMode
    ? "rgba(0, 0, 0, 0.08)"
    : "rgba(255, 255, 255, 0.08)";
  return `
    /* Primary Colors */
    --color-primary: ${theme.primary};
    --color-primary-hover: ${theme.primaryHover};
    --color-primary-active: ${theme.primaryActive};
    --color-secondary: ${theme.secondary};
    --color-secondary-hover: ${theme.secondaryHover};
    
    /* Background Colors */
    --color-bg-primary: ${theme.bg.primary};
    --color-bg-secondary: ${theme.bg.secondary};
    --color-bg-tertiary: ${theme.bg.tertiary};
    --color-bg-input: ${theme.bg.input};
    --color-bg-hover: ${theme.bg.hover};
    --color-bg-selected: ${theme.bg.selected};
    
    /* Text Colors */
    --color-text-primary: ${theme.text.primary};
    --color-text-secondary: ${theme.text.secondary};
    --color-text-tertiary: ${theme.text.tertiary};
    --color-text-inverse: ${theme.text.inverse};
    
    /* Syntax Colors */
    --color-syntax-keyword: ${theme.syntax.keyword};
    --color-syntax-string: ${theme.syntax.string};
    --color-syntax-number: ${theme.syntax.number};
    --color-syntax-function: ${theme.syntax.function};
    --color-syntax-declaration: ${declarationSyntaxColor};
    --color-syntax-comment: ${theme.syntax.comment};
    --color-syntax-variable: ${theme.syntax.variable};
    --color-syntax-operator: ${theme.syntax.operator};
    --color-syntax-property: ${theme.syntax.property};
    --color-syntax-tag: ${theme.syntax.tag};
    --color-syntax-attribute: ${theme.syntax.attribute};
    
    /* Status Colors */
    --color-status-error: ${theme.status.error};
    --color-status-warning: ${theme.status.warning};
    --color-status-success: ${theme.status.success};
    --color-status-info: ${theme.status.info};
    
    /* Diff Colors */
    --color-diff-added: ${theme.diff.added};
    --color-diff-added-bg: ${theme.diff.addedBg};
    --color-diff-removed: ${theme.diff.removed};
    --color-diff-removed-bg: ${theme.diff.removedBg};
    --color-diff-modified: ${theme.diff.modified};
    --color-diff-modified-bg: ${theme.diff.modifiedBg};
    
    /* Git Gutter Colors */
    --color-git-added: ${theme.git.added};
    --color-git-modified: ${theme.git.modified};
    --color-git-deleted: ${theme.git.deleted};
    --iris-editorGutter-addedBackground: ${theme.git.added};
    --iris-editorGutter-modifiedBackground: ${theme.git.modified};
    --iris-editorGutter-deletedBackground: ${theme.git.deleted};
    
    /* UI Elements */
    --color-border: ${theme.border};
    --color-border-light: ${theme.borderLight};
    --color-shadow: ${theme.shadow};

    /* Desktop titlebar chrome */
    --color-titlebar-bg-start: ${theme.bg.secondary};
    --color-titlebar-bg-end: ${theme.bg.primary};
    --color-titlebar-border: ${theme.border};
    --color-titlebar-text: ${theme.text.primary};
    --color-titlebar-search-bg: ${theme.bg.tertiary};
    --color-titlebar-search-border: ${theme.borderLight};
    --color-titlebar-search-text: ${theme.text.primary};
    --color-titlebar-search-placeholder: ${theme.text.tertiary};
    --color-titlebar-chrome-bg: ${theme.bg.tertiary};
    --color-titlebar-agent-bg: ${theme.bg.selected};
    --color-titlebar-chrome-border: ${theme.borderLight};
    --color-titlebar-chrome-hover: ${titlebarChromeHover};
    --color-titlebar-accent-bg: ${theme.primary};
    --color-titlebar-accent-hover: ${theme.primaryHover};
    --color-titlebar-accent-text: ${theme.text.inverse};
    
    /* Button Colors */
    --color-button-primary: ${theme.button.primary};
    --color-button-primary-hover: ${theme.button.primaryHover};
    --color-button-secondary: ${theme.button.secondary};
    --color-button-secondary-hover: ${theme.button.secondaryHover};

    /* Terminal Colors */
    --terminal-bg: ${theme.terminal.background};
    --terminal-header-bg: ${theme.terminal.headerBackground};
    --terminal-text: ${theme.terminal.text};
    --terminal-tab-text: ${theme.terminal.tabText};
    --terminal-tab-hover: ${theme.terminal.tabHover};
    --terminal-border: ${theme.terminal.border};
    --terminal-command: ${theme.terminal.command};
    --terminal-error: ${theme.terminal.error};
    --terminal-success: ${theme.terminal.success};
    --terminal-system: ${theme.terminal.system};
    --terminal-prompt: ${theme.terminal.prompt};
    --terminal-cursor: ${theme.terminal.cursor};
    --terminal-placeholder: ${theme.terminal.placeholder};
    --terminal-scrollbar: ${theme.terminal.scrollbar};
    --terminal-scrollbar-hover: ${theme.terminal.scrollbarHover};
    --terminal-selection: ${theme.terminal.selection};
    --terminal-ansi-black: ${theme.terminal.black};
    --terminal-ansi-red: ${theme.terminal.red};
    --terminal-ansi-green: ${theme.terminal.green};
    --terminal-ansi-yellow: ${theme.terminal.yellow};
    --terminal-ansi-blue: ${theme.terminal.blue};
    --terminal-ansi-magenta: ${theme.terminal.magenta};
    --terminal-ansi-cyan: ${theme.terminal.cyan};
    --terminal-ansi-white: ${theme.terminal.white};
    --terminal-ansi-bright-black: ${theme.terminal.brightBlack};
    --terminal-ansi-bright-red: ${theme.terminal.brightRed};
    --terminal-ansi-bright-green: ${theme.terminal.brightGreen};
    --terminal-ansi-bright-yellow: ${theme.terminal.brightYellow};
    --terminal-ansi-bright-blue: ${theme.terminal.brightBlue};
    --terminal-ansi-bright-magenta: ${theme.terminal.brightMagenta};
    --terminal-ansi-bright-cyan: ${theme.terminal.brightCyan};
    --terminal-ansi-bright-white: ${theme.terminal.brightWhite};
  `;
};
