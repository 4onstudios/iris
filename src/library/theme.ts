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
} as const;

export type ThemeMode = (typeof THEME_MODES)[keyof typeof THEME_MODES];

export const DEFAULT_THEME_MODE: ThemeMode = THEME_MODES.dark;

export const normalizeThemeMode = (mode?: string | null): ThemeMode => {
  if (mode === THEME_MODES.light) {
    return THEME_MODES.light;
  }

  if (mode === THEME_MODES.oneDark) {
    return THEME_MODES.oneDark;
  }

  if (mode === THEME_MODES.githubDark) {
    return THEME_MODES.githubDark;
  }

  if (mode === THEME_MODES.tokyoNight) {
    return THEME_MODES.tokyoNight;
  }

  if (mode === THEME_MODES.quietLight) {
    return THEME_MODES.quietLight;
  }

  return DEFAULT_THEME_MODE;
};

export const themes = {
  dark: {
    // Primary Colors
    primary: "#0084FF", // Accessible blue (WCAG AA with white)
    primaryHover: "#0066CC",
    primaryActive: "#0052A3",

    // Secondary Colors
    secondary: "#7C3AED", // Purple
    secondaryHover: "#6D28D9",

    // Background Colors
    bg: {
      primary: "#1E1E1E", // Main background
      secondary: "#252526", // Sidebar/secondary areas
      tertiary: "#2D2D30", // Tertiary areas
      input: "#3C3C3C", // Input fields
      hover: "#2D2D30",
      selected: "#094771", // Selected state
    },

    // Text Colors
    text: {
      primary: "#E0E0E0", // Main text (WCAG AAA with #1E1E1E)
      secondary: "#B4B4B4", // Secondary text
      tertiary: "#858585", // Disabled/tertiary text
      inverse: "#1E1E1E", // Text on light backgrounds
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
      error: "#F14C4C", // Red
      warning: "#CCA700", // Orange
      success: "#4EC9B0", // Green
      info: "#3B8EEA", // Blue
    },

    // Code Diff Colors
    diff: {
      added: "#4EC9B0", // Green
      addedBg: "rgba(78, 201, 176, 0.15)",
      removed: "#F14C4C", // Red
      removedBg: "rgba(241, 76, 76, 0.15)",
      modified: "#569CD6", // Blue
      modifiedBg: "rgba(86, 156, 214, 0.15)",
    },

    // Git Gutter Colors (Sublime Text style)
    git: {
      added: "#4EC9B0", // Green bar for new lines
      modified: "#569CD6", // Blue bar for modified lines
      deleted: "#F14C4C", // Red bar for deleted lines
    },

    // UI Elements
    border: "#3C3C3C",
    borderLight: "#454545",
    shadow: "rgba(0, 0, 0, 0.4)",

    // Button Colors
    button: {
      primary: "#0084FF",
      primaryHover: "#0066CC",
      secondary: "#3C3C3C",
      secondaryHover: "#454545",
    },

    terminal: {
      background: "#1E1E1E",
      headerBackground: "#252526",
      text: "#D4D4D4",
      tabText: "#B0B7C3",
      tabHover: "#2D2D30",
      border: "#3E3E42",
      command: "#4EC9B0",
      error: "#F48771",
      success: "#89D185",
      system: "#C586C0",
      prompt: "#569CD6",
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
    primary: "#0066CC", // Professional blue
    primaryHover: "#0052A3",
    primaryActive: "#003D80",

    // Secondary Colors
    secondary: "#7C3AED", // Purple
    secondaryHover: "#6D28D9",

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
      error: "#E81123", // Red
      warning: "#FFB900", // Orange
      success: "#107C10", // Green
      info: "#0078D4", // Blue
    },

    // Code Diff Colors
    diff: {
      added: "#107C10", // Green
      addedBg: "rgba(16, 124, 16, 0.1)",
      removed: "#E81123", // Red
      removedBg: "rgba(232, 17, 35, 0.1)",
      modified: "#0078D4", // Blue
      modifiedBg: "rgba(0, 120, 212, 0.1)",
    },

    // Git Gutter Colors (Sublime Text style)
    git: {
      added: "#107C10", // Green bar for new lines
      modified: "#0078D4", // Blue bar for modified lines
      deleted: "#E81123", // Red bar for deleted lines
    },

    // UI Elements
    border: "#D0D0D0",
    borderLight: "#E8E8E8",
    shadow: "rgba(0, 0, 0, 0.1)",

    // Button Colors
    button: {
      primary: "#0066CC",
      primaryHover: "#0052A3",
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
};

export const getTheme = (mode: string = DEFAULT_THEME_MODE) => {
  return themes[normalizeThemeMode(mode)] || themes.dark;
};

/**
 * CSS Variables setup for theme
 * Apply to root element to enable theme switching
 */
export const getCSSVariables = (mode: string = DEFAULT_THEME_MODE) => {
  const theme = getTheme(mode);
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
    
    /* UI Elements */
    --color-border: ${theme.border};
    --color-border-light: ${theme.borderLight};
    --color-shadow: ${theme.shadow};
    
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
