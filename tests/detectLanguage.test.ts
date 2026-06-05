/**
 * @jest-environment jsdom
 */

// Stub CSS vars before module-level code in CodeEditor runs
// Mock Monaco and React before importing CodeEditor
jest.mock("@monaco-editor/react", () => ({
  __esModule: true,
  default: () => null,
  useMonaco: () => null,
}));
jest.mock("monaco-editor", () => ({}));
jest.mock("../src/components/icons", () => ({
  CheckMark: "CheckMark",
}));
jest.mock("../src/library/editorTheme", () => ({
  EDITOR_THEMES: [],
  resolveEditorTheme: () => "iris-dark",
  getStoredEditorTheme: () => "iris-dark",
  normalizeEditorTheme: (t: string) => t,
}));
jest.mock("../src/contexts/ThemeContext", () => ({
  useTheme: () => ({ mode: "dark" }),
}));
jest.mock("../src/library/eventBus", () => ({
  eventBus: { subscribe: jest.fn(() => jest.fn()), emit: jest.fn() },
  Events: {},
}));
jest.mock("../src/components/Alert", () => () => null);
jest.mock("../src/containers/RateLimitMessage", () => () => null);

// Stub getComputedStyle (jsdom may not have CSS vars)
Object.defineProperty(window, "getComputedStyle", {
  value: () => ({ getPropertyValue: () => "" }),
});

import { detectLanguageFromFilename } from "../src/containers/CodeEditor";

describe("detectLanguageFromFilename – dotfiles", () => {
  it("returns plaintext for .gitignore", () => {
    const lang = detectLanguageFromFilename(".gitignore");
    expect(lang.value).toBe("plaintext");
  });

  it("returns plaintext for .gitattributes", () => {
    expect(detectLanguageFromFilename(".gitattributes").value).toBe("plaintext");
  });

  it("returns plaintext for .dockerignore", () => {
    expect(detectLanguageFromFilename(".dockerignore").value).toBe("plaintext");
  });

  it("returns plaintext for .npmignore", () => {
    expect(detectLanguageFromFilename(".npmignore").value).toBe("plaintext");
  });

  it("returns plaintext for .env", () => {
    expect(detectLanguageFromFilename(".env").value).toBe("plaintext");
  });

  it("returns plaintext for .env.local", () => {
    expect(detectLanguageFromFilename(".env.local").value).toBe("plaintext");
  });

  it("returns plaintext for .editorconfig", () => {
    expect(detectLanguageFromFilename(".editorconfig").value).toBe("plaintext");
  });

  it("returns plaintext for .nvmrc", () => {
    expect(detectLanguageFromFilename(".nvmrc").value).toBe("plaintext");
  });

  it("returns plaintext for Makefile", () => {
    expect(detectLanguageFromFilename("Makefile").value).toBe("plaintext");
  });

  it("returns plaintext for Dockerfile", () => {
    expect(detectLanguageFromFilename("Dockerfile").value).toBe("plaintext");
  });

  it("returns json for .eslintrc", () => {
    expect(detectLanguageFromFilename(".eslintrc").value).toBe("json");
  });

  it("returns json for .prettierrc", () => {
    expect(detectLanguageFromFilename(".prettierrc").value).toBe("json");
  });

  it("returns json for .babelrc", () => {
    expect(detectLanguageFromFilename(".babelrc").value).toBe("json");
  });
});

describe("detectLanguageFromFilename – standard extensions", () => {
  it("returns python for .py", () => {
    expect(detectLanguageFromFilename("script.py").value).toBe("python");
  });

  it("returns typescript for .ts", () => {
    expect(detectLanguageFromFilename("app.ts").value).toBe("typescript");
  });

  it("returns javascript for .js", () => {
    expect(detectLanguageFromFilename("index.js").value).toBe("javascript");
  });

  it("returns json for .json", () => {
    expect(detectLanguageFromFilename("data.json").value).toBe("json");
  });

  it("returns shell for .sh", () => {
    expect(detectLanguageFromFilename("run.sh").value).toBe("shell");
  });

  it("returns gdscript language id for .gd", () => {
    expect(detectLanguageFromFilename("player.gd").value).toBe("gdscript");
  });

  it("returns markdown for .md", () => {
    expect(detectLanguageFromFilename("README.md").value).toBe("markdown");
  });

  it("returns generic code for unknown extension", () => {
    expect(detectLanguageFromFilename("archive.xyz").value).toBe("genericcode");
  });

  it("returns plaintext for undefined", () => {
    expect(detectLanguageFromFilename(undefined).value).toBe("plaintext");
  });

  it("returns plaintext for no extension", () => {
    expect(detectLanguageFromFilename("Makefile2").value).toBe("plaintext");
  });

  it("handles nested path: returns type for basename", () => {
    expect(detectLanguageFromFilename("src/config/.gitignore").value).toBe("plaintext");
  });
});
