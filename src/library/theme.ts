/**
 * Professional IDE Theme System with WCAG AA Accessibility
 * Designed for agentic coding assistants
 */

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
  },
};

export const getTheme = (mode = "dark") => {
  return themes[mode] || themes.dark;
};

/**
 * CSS Variables setup for theme
 * Apply to root element to enable theme switching
 */
export const getCSSVariables = (mode = "dark") => {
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
  `;
};
