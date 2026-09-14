import React, { createContext, useContext, useEffect, useState } from "react";
import {
  DEFAULT_THEME_MODE,
  getCSSVariables,
  normalizeThemeMode,
  THEME_MODES,
} from "../library/theme";

const ThemeContext = createContext<any>(null);

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
};

export const ThemeProvider = ({ children }) => {
  const [mode, setMode] = useState(() => {
    // Check localStorage first
    const saved = localStorage.getItem("iris-theme-mode");
    if (saved) return normalizeThemeMode(saved);

    // Check system preference
    if (
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    ) {
      return THEME_MODES.dark;
    }

    return DEFAULT_THEME_MODE; // Default to dark mode for professional IDE
  });

  // Apply theme to document root
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", mode);

    // Set CSS variables
    root.style.cssText = getCSSVariables(mode);

    // Save preference
    try {
      localStorage.setItem("iris-theme-mode", mode);
    } catch (err) {
      console.error("Error saving theme mode to localStorage:", err);
    }
  }, [mode]);

  const toggleTheme = () => {
    setMode((prevMode) =>
      prevMode === THEME_MODES.light ? THEME_MODES.dark : THEME_MODES.light,
    );
  };

  return (
    <ThemeContext.Provider value={{ mode, setMode, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};
