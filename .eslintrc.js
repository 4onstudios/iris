module.exports = {
  env: {
    browser: true,
    es2021: true,
    node: true,
  },
  extends: ["eslint:recommended", "plugin:react/recommended"],
  parserOptions: {
    ecmaFeatures: {
      jsx: true,
      js: true,
    },
    ecmaVersion: 12,
    sourceType: "module",
  },
  plugins: ["react"],
  rules: {
    // "no-console": "off",
    quotes: ["error", "double"],
    "react/prop-types": "off", // Disable PropTypes validation (not using PropTypes)
    "no-unused-vars": "warn", // Warn instead of error for unused variables
    "no-constant-condition": "warn",
    "no-undef": "error", // Keep undefined variable errors
    "no-useless-escape": "warn",
    "no-case-declarations": "warn",
    "react/no-unknown-property": "warn",
    "react/no-unescaped-entities": "warn",
    "react/display-name": "off",
    "react/jsx-key": "error", // Keep missing key errors
    "react-hooks/exhaustive-deps": "off", // Rule not found, disable it
  },
  settings: {
    react: {
      version: "detect",
    },
  },
};
