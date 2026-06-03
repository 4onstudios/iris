/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

jest.mock("@monaco-editor/react", () => ({
  __esModule: true,
  default: () => <div data-testid="monaco-editor" />,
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

jest.mock("../src/components/LazySyntaxHighlighter", () => ({
  __esModule: true,
  default: ({ language, children }: { language?: string; children?: React.ReactNode }) => (
    <div data-testid="lazy-syntax" data-language={language || "text"}>
      {children}
    </div>
  ),
}));

jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children, components }: { children?: React.ReactNode; components?: Record<string, any> }) => {
    const content = typeof children === "string" ? children : String(children || "");
    const fencedCodeMatch = content.match(/```([^\n]*)\n([\s\S]*?)```/);

    if (fencedCodeMatch && components?.code) {
      const lang = fencedCodeMatch[1]?.trim() || "text";
      const codeContent = fencedCodeMatch[2] || "";
      return (
        <div data-testid="react-markdown">
          {components.code({
            inline: false,
            className: `language-${lang}`,
            children: codeContent,
          })}
        </div>
      );
    }

    return <div data-testid="react-markdown">{content}</div>;
  },
}));

const cssVars: Record<string, string> = {
  "--search-highlight-duration": "2000",
  "--app-code-font-size-base": "11",
};

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({
    getPropertyValue: (name: string) => cssVars[name] || "",
  }),
});

import CodeEditor from "../src/containers/CodeEditor";

const baseProps = {
  language: { label: "Markdown", value: "markdown", compilerId: null, mode: null },
  onSelectLanguage: jest.fn(),
  isRateLimited: false,
  diffs: [],
  onChange: jest.fn(),
};

describe("CodeEditor markdown preview", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.clearAllMocks();
  });

  it("defaults to preview mode when currentFile.preferMarkdownPreview is true", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          code={["# Title", "Some text"]}
          currentFile={{
            path: "README.md",
            name: "README.md",
            preferMarkdownPreview: true,
            content: "# Title\nSome text",
          }}
        />,
        container,
      );
    });

    expect(container.querySelector(".markdown-file-preview")).not.toBeNull();
    expect(container.querySelector('[data-testid="react-markdown"]')).not.toBeNull();
  });

  it("renders fenced code blocks via LazySyntaxHighlighter", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          code={["```ts", "const value = 1;", "```"]}
          currentFile={{
            path: "notes.md",
            name: "notes.md",
            preferMarkdownPreview: true,
          }}
        />,
        container,
      );
    });

    const lazySyntaxNode = container.querySelector('[data-testid="lazy-syntax"]');
    expect(lazySyntaxNode).not.toBeNull();
    expect(lazySyntaxNode?.getAttribute("data-language")).toBe("ts");
    expect(lazySyntaxNode?.textContent).toContain("const value = 1;");
  });

  it("uses previewUrl for image previews instead of the raw file path", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          code={[]}
          currentFile={{
            path: "/Users/me/example.png",
            name: "example.png",
            type: "image",
            previewUrl: "asset://localhost/Users/me/example.png",
          }}
        />,
        container,
      );
    });

    const imageNode = container.querySelector(".image-viewer img");
    expect(imageNode).not.toBeNull();
    expect(imageNode?.getAttribute("src")).toBe(
      "asset://localhost/Users/me/example.png",
    );
  });

  it("does not fall back to the raw file path for image previews", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          code={[]}
          currentFile={{
            path: "/Users/me/raw-only.png",
            name: "raw-only.png",
            type: "image",
          }}
        />,
        container,
      );
    });

    const imageNode = container.querySelector(".image-viewer img");
    expect(imageNode).not.toBeNull();
    expect(imageNode?.getAttribute("src")).not.toBe("/Users/me/raw-only.png");
  });

  it("renders gif previews through the preview URL", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          code={[]}
          currentFile={{
            path: "/Users/me/animated.gif",
            name: "animated.gif",
            type: "image",
            previewUrl: "asset://localhost/Users/me/animated.gif",
          }}
        />,
        container,
      );
    });

    const imageNode = container.querySelector(".image-viewer img");
    expect(imageNode?.getAttribute("src")).toBe(
      "asset://localhost/Users/me/animated.gif",
    );
  });

  it("renders svg previews through the preview URL", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          code={[]}
          currentFile={{
            path: "/Users/me/vector.svg",
            name: "vector.svg",
            type: "image",
            previewUrl: "asset://localhost/Users/me/vector.svg",
          }}
        />,
        container,
      );
    });

    const imageNode = container.querySelector(".image-viewer img");
    expect(imageNode?.getAttribute("src")).toBe(
      "asset://localhost/Users/me/vector.svg",
    );
  });

  it("defaults to SVG preview mode when currentFile.preferSvgPreview is true", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          language={{ label: "SVG", value: "svg", compilerId: null, mode: null }}
          code={[
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">',
            '<circle cx="5" cy="5" r="4" fill="red" />',
            "</svg>",
          ]}
          currentFile={{
            path: "icons/logo.svg",
            name: "logo.svg",
            preferSvgPreview: true,
          }}
        />,
        container,
      );
    });

    const imageNode = container.querySelector('.markdown-file-preview img');
    expect(imageNode).not.toBeNull();
    expect(imageNode?.getAttribute("src")?.startsWith("data:image/svg+xml")).toBe(true);
  });
});
