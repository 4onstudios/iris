/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

let mockMonacoMountSequence = 0;

jest.mock("@monaco-editor/react", () => ({
  __esModule: true,
  default: class MockMonacoEditor extends (require("react").Component) {
    mountId: number;

    constructor(props: any) {
      super(props);
      mockMonacoMountSequence += 1;
      this.mountId = mockMonacoMountSequence;
    }

    render() {
      const props = this.props as { path?: string; language?: string };
      return (
        <div
          data-testid="monaco-editor"
          data-path={props?.path || ""}
          data-language={props?.language || ""}
          data-mount-id={String(this.mountId)}
        />
      );
    }
  },
  DiffEditor: (props: any) => (
    <div
      data-testid="monaco-diff-editor"
      data-original={props?.original || ""}
      data-modified={props?.modified || ""}
      data-language={props?.language || ""}
    />
  ),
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

import CodeEditor, { dismissEditorOverlayMessage } from "../src/containers/CodeEditor";

const baseProps = {
  language: { label: "Markdown", value: "markdown", compilerId: null, mode: null },
  onSelectLanguage: jest.fn(),
  isRateLimited: false,
  diffs: [],
  code: [],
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
    mockMonacoMountSequence = 0;
    jest.clearAllMocks();
  });

  it("reuses Monaco when switching across code file types", async () => {
    const cases = [
      {
        path: "src/app.ts",
        name: "app.ts",
        language: { label: "TypeScript", value: "typescript", compilerId: null, mode: null },
        expectedMonacoLanguage: "typescript",
      },
      {
        path: "src/app.js",
        name: "app.js",
        language: { label: "JavaScript", value: "javascript", compilerId: null, mode: null },
        expectedMonacoLanguage: "javascript",
      },
      {
        path: "config/settings.json",
        name: "settings.json",
        language: { label: "JSON", value: "json", compilerId: null, mode: null },
        expectedMonacoLanguage: "json",
      },
      {
        path: "notes/README.md",
        name: "README.md",
        language: { label: "Markdown", value: "markdown", compilerId: null, mode: null },
        expectedMonacoLanguage: "markdown",
      },
      {
        path: "godot/player.gd",
        name: "player.gd",
        language: { label: "GDScript", value: "gdscript", compilerId: null, mode: null },
        expectedMonacoLanguage: "generic-code",
      },
      {
        path: "mystery/archive.xyz",
        name: "archive.xyz",
        language: { label: "Generic Code", value: "genericcode", compilerId: null, mode: null },
        expectedMonacoLanguage: "generic-code",
      },
      {
        path: "notes/plain.txt",
        name: "plain.txt",
        language: { label: "Plain Text", value: "plaintext", compilerId: null, mode: null },
        expectedMonacoLanguage: "plaintext",
      },
    ];

    const mountIds: string[] = [];

    for (const testCase of cases) {
      await act(async () => {
        ReactDOM.render(
          <CodeEditor
            {...baseProps}
            language={testCase.language}
            code={["content"]}
            currentFile={{
              path: testCase.path,
              name: testCase.name,
            }}
          />,
          container,
        );
      });

      const monacoNode = container.querySelector('[data-testid="monaco-editor"]');
      expect(monacoNode).not.toBeNull();
      expect(monacoNode?.getAttribute("data-path")).toBe(`file:///${testCase.path}`);
      expect(monacoNode?.getAttribute("data-language")).toBe(
        testCase.expectedMonacoLanguage,
      );
      mountIds.push(monacoNode?.getAttribute("data-mount-id") || "");
    }

    expect(new Set(mountIds).size).toBe(1);
  });

  it("uses DiffEditor for active diff sessions", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          diffs={[
            {
              id: "hunk-1",
              newStart: 1,
              newLines: 1,
              oldStart: 1,
              oldLines: 1,
            } as any,
          ]}
          code={["const updated = true;"]}
          currentFile={{
            path: "src/app.ts",
            name: "app.ts",
          }}
          currentDiffData={{
            filePath: "src/app.ts",
            originalContent: "const updated = false;",
            modifiedContent: "const updated = true;",
          }}
        />,
        container,
      );
    });

    const diffNode = container.querySelector('[data-testid="monaco-diff-editor"]');
    const monacoNode = container.querySelector('[data-testid="monaco-editor"]');

    expect(diffNode).not.toBeNull();
    expect(diffNode?.getAttribute("data-original")).toBe("const updated = false;");
    expect(diffNode?.getAttribute("data-modified")).toBe("const updated = true;");
    expect(monacoNode).toBeNull();
  });

  it("uses the correct viewer for non-code file types without mounting Monaco", async () => {
    const cases = [
      {
        label: "image",
        currentFile: {
          path: "/Users/me/example.png",
          name: "example.png",
          type: "image",
          previewUrl: "asset://localhost/Users/me/example.png",
        },
        expectedSelector: ".image-viewer img",
      },
      {
        label: "video",
        currentFile: {
          path: "/Users/me/demo.mp4",
          name: "demo.mp4",
          type: "video",
          previewUrl: "asset://localhost/Users/me/demo.mp4",
        },
        expectedSelector: ".video-viewer video",
      },
      {
        label: "audio",
        currentFile: {
          path: "/Users/me/theme.mp3",
          name: "theme.mp3",
          type: "audio",
          previewUrl: "asset://localhost/Users/me/theme.mp3",
        },
        expectedSelector: ".video-viewer audio",
      },
      {
        label: "pdf",
        currentFile: {
          path: "/Users/me/doc.pdf",
          name: "doc.pdf",
          type: "pdf",
          previewUrl: "asset://localhost/Users/me/doc.pdf",
        },
        expectedSelector: "iframe",
      },
      {
        label: "markdown preview",
        currentFile: {
          path: "README.md",
          name: "README.md",
          preferMarkdownPreview: true,
          content: "# Title\nSome text",
        },
        language: { label: "Markdown", value: "markdown", compilerId: null, mode: null },
        code: ["# Title", "Some text"],
        expectedSelector: ".markdown-file-preview",
      },
      {
        label: "svg preview",
        currentFile: {
          path: "icons/logo.svg",
          name: "logo.svg",
          preferSvgPreview: true,
        },
        language: { label: "SVG", value: "svg", compilerId: null, mode: null },
        code: [
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">',
          '<circle cx="5" cy="5" r="4" fill="red" />',
          "</svg>",
        ],
        expectedSelector: ".markdown-file-preview img",
      },
    ];

    for (const testCase of cases) {
      await act(async () => {
        ReactDOM.render(
          <CodeEditor
            {...baseProps}
            language={testCase.language || baseProps.language}
            code={testCase.code || []}
            currentFile={testCase.currentFile}
          />,
          container,
        );
      });

      expect(container.querySelector(testCase.expectedSelector)).not.toBeNull();
      expect(
        container.querySelector('[data-testid="monaco-editor"]'),
      ).toBeNull();
    }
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

  it("accepts the current diff hunk from the toolbar", async () => {
    const onResolveDiff = jest.fn();
    const onRejectDiff = jest.fn();
    const diff = {
      id: "hunk-1",
      sessionVersion: 3,
      newStart: 1,
      newLines: 1,
      oldStart: 1,
      oldLines: 1,
      modifiedRangeStart: 1,
      modifiedRangeLines: 1,
    };

    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          diffs={[diff] as any}
          code={["const value = 1;"]}
          onResolveDiff={onResolveDiff}
          onRejectDiff={onRejectDiff}
          onResolveAllDiffs={jest.fn()}
          currentFile={{ path: "src/app.ts", name: "app.ts" }}
        />,
        container,
      );
    });

    const acceptButton = container.querySelector(
      'button[aria-label="Accept Current Change"]',
    ) as HTMLButtonElement | null;
    expect(acceptButton).not.toBeNull();

    await act(async () => {
      acceptButton?.click();
    });

    expect(onResolveDiff).toHaveBeenCalledWith(diff);
    expect(onRejectDiff).not.toHaveBeenCalled();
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

  it("dismisses the Monaco overlay message when present", () => {
    const editorHost = document.createElement("div");
    const overlayMessage = document.createElement("div");
    overlayMessage.className = "monaco-editor-overlaymessage";
    editorHost.appendChild(overlayMessage);

    expect(dismissEditorOverlayMessage(editorHost)).toBe(true);
    expect(overlayMessage.style.display).toBe("none");
    expect(overlayMessage.getAttribute("aria-hidden")).toBe("true");
  });

  it("does nothing when the Monaco overlay message is absent", () => {
    const editorHost = document.createElement("div");

    expect(dismissEditorOverlayMessage(editorHost)).toBe(false);
  });
});
