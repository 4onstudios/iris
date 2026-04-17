# Iris IDE - Theme System Documentation

## Overview

Iris now features a professional, accessible theme system with full light and dark mode support. The theme system is built with WCAG AA accessibility standards in mind, making it suitable for professional developers using agentic coding assistants.

## Features

✅ **Light & Dark Modes** - Seamless theme switching with system preference detection
✅ **WCAG AA Compliant** - All color combinations meet accessibility standards
✅ **Professional IDE Styling** - Inspired by industry-standard editors (VS Code, JetBrains)
✅ **Syntax Highlighting** - Distinct colors for code elements in both themes
✅ **Persistent Storage** - User theme preference is saved to localStorage
✅ **Smooth Transitions** - CSS transitions for comfortable theme switching
✅ **Comprehensive Coverage** - All UI components themed consistently

## Theme Colors

### Dark Mode (Default)

Professional dark theme optimized for extended coding sessions:

- **Background**: #1E1E1E (main), #252526 (secondary), #2D2D30 (tertiary)
- **Text**: #E0E0E0 (primary), #B4B4B4 (secondary)
- **Primary Accent**: #0084FF (Blue)
- **Status Colors**: Error (#F14C4C), Warning (#CCA700), Success (#4EC9B0), Info (#3B8EEA)

### Light Mode

Clean light theme for daytime usage and accessibility:

- **Background**: #FFFFFF (main), #F3F3F3 (secondary), #EBEBEB (tertiary)
- **Text**: #1E1E1E (primary), #424242 (secondary)
- **Primary Accent**: #0066CC (Blue)
- **Status Colors**: Error (#E81123), Warning (#FFB900), Success (#107C10), Info (#0078D4)

## Syntax Highlighting

Both modes include comprehensive syntax highlighting for multiple languages:

- **Keywords**: Control flow statements
- **Strings**: String literals with distinct color
- **Numbers**: Numeric constants
- **Functions**: Function calls and definitions
- **Comments**: Code comments with gray tone
- **Variables**: Variable names and identifiers
- **Operators**: Mathematical and logical operators
- **Properties**: Object properties and attributes

## Usage

### Using the Theme Toggle

Users can switch themes by clicking the sun/moon icon in the top-left corner of the application. The preference is automatically saved.

### For Developers

#### Accessing the Current Theme

```javascript
import { useTheme } from "../contexts/ThemeContext";

function MyComponent() {
  const { mode, setMode, toggleTheme } = useTheme();

  return <button onClick={toggleTheme}>Current theme: {mode}</button>;
}
```

#### Using CSS Variables

All colors are available as CSS custom properties:

```css
.my-element {
  background-color: var(--color-bg-primary);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border);
}

.my-button {
  background-color: var(--color-primary);
  color: var(--color-text-inverse);
}

/* Status colors */
.error {
  color: var(--color-status-error);
}
.warning {
  color: var(--color-status-warning);
}
.success {
  color: var(--color-status-success);
}
```

### Typography Tokens

Use these font tokens consistently across the UI:

- `--app-ui-font-family` for regular UI text: buttons, inputs, labels, and body copy.
- `--app-display-font-family` for headings and prominent titles.
- `--app-mono-font-family` for code, file paths, logs, and terminal-like output.

Quick examples:

```css
/* Standard UI controls */
.panel,
.button,
.form-label {
  font-family: var(--app-ui-font-family);
}

/* Headings */
.section-title,
h1,
h2 {
  font-family: var(--app-display-font-family);
}

/* Code / technical text */
code,
pre,
.file-path,
.terminal-line {
  font-family: var(--app-mono-font-family);
}
```

Guidelines:

- Prefer tokens over hardcoded font stacks in component styles.
- Use `inherit` only when the parent already applies the correct token.
- Keep code-focused UI in mono fonts for readability and alignment.

## Available CSS Variables

### Primary Colors

- `--color-primary`
- `--color-primary-hover`
- `--color-primary-active`
- `--color-secondary`
- `--color-secondary-hover`

### Background Colors

- `--color-bg-primary` (Main background)
- `--color-bg-secondary` (Sidebar/panels)
- `--color-bg-tertiary` (Tertiary areas)
- `--color-bg-input` (Input fields)
- `--color-bg-hover` (Hover state)
- `--color-bg-selected` (Selected state)

### Text Colors

- `--color-text-primary` (Main text)
- `--color-text-secondary` (Secondary text)
- `--color-text-tertiary` (Disabled/tertiary)
- `--color-text-inverse` (On backgrounds)

### Syntax Colors

- `--color-syntax-keyword`
- `--color-syntax-string`
- `--color-syntax-number`
- `--color-syntax-function`
- `--color-syntax-comment`
- `--color-syntax-variable`
- `--color-syntax-operator`
- `--color-syntax-property`
- `--color-syntax-tag`
- `--color-syntax-attribute`

### Status Colors

- `--color-status-error`
- `--color-status-warning`
- `--color-status-success`
- `--color-status-info`

### Diff Colors

- `--color-diff-added`
- `--color-diff-added-bg`
- `--color-diff-removed`
- `--color-diff-removed-bg`
- `--color-diff-modified`
- `--color-diff-modified-bg`

### UI Elements

- `--color-border` (Primary borders)
- `--color-border-light` (Light borders)
- `--color-shadow` (Shadow color)
- `--color-button-primary`
- `--color-button-primary-hover`
- `--color-button-secondary`
- `--color-button-secondary-hover`

## Files Structure

```
src/
├── library/
│   └── theme.js                 # Theme definitions and CSS variable generator
├── contexts/
│   └── ThemeContext.js          # React context for theme state
├── components/
│   └── ThemeToggle.js           # Theme toggle button component
└── styles/
    ├── theme.css               # CSS variables and dark/light mode
    └── ThemeToggle.css         # Theme toggle button styling
```

## Accessibility

The theme system ensures:

- **WCAG AA Compliance**: All text/background combinations have sufficient contrast
- **Color Blindness**: Color choices are distinguishable for people with color vision deficiency
- **Focus States**: Clear visual feedback for keyboard navigation
- **Reduced Motion**: Respects `prefers-reduced-motion` system preference
- **Font Support**: Professional monospace fonts for code editors

## Browser Support

- Chrome/Edge 90+
- Firefox 88+
- Safari 14+
- All modern browsers with CSS custom properties support

## Performance

- **No Runtime Overhead**: CSS variables are natively supported
- **Instant Switching**: Theme changes apply immediately
- **Small Bundle Size**: No additional dependencies required
- **LocalStorage**: Persistent user preference without server calls

## Future Enhancements

Potential improvements:

- Custom theme creation/export
- Additional built-in themes (Solarized, Dracula, GitHub, etc.)
- Per-component theme overrides
- Accessibility audit tools
- Color contrast checker

---

**Built with accessibility and professional IDE standards in mind for agentic coding assistants.**
