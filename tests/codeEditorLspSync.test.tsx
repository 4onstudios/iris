/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const changeListeners: Array<() => void> = [];
let cursorPositionListener: ((event: { position: { lineNumber: number; column: number } }) => void) | null = null;
let modelValue = "const value = 1;";
const registeredActions: Array<{ id: string; run?: (editor: any) => Promise<void> | void }> = [];
const registeredDefinitionProviders: Array<{ language: string; provider: any }> = [];
const registeredDeclarationProviders: Array<{ language: string; provider: any }> = [];

const mockModel = {
  uri: { toString: () => "file:///mock-model" },
  getValue: jest.fn(() => modelValue),
  getLineCount: jest.fn(() => Math.max(1, modelValue.split("\n").length)),
  getValueLength: jest.fn(() => modelValue.length),
  getLineContent: jest.fn((line: number) => modelValue.split("\n")[line - 1] || ""),
  getLineMaxColumn: jest.fn(() => 80),
  getValueInRange: jest.fn(() => ""),
  getFullModelRange: jest.fn(() => ({})),
  updateOptions: jest.fn(),
  deltaDecorations: jest.fn(() => []),
  onDidChangeContent: jest.fn(() => ({ dispose: jest.fn() })),
  pushEditOperations: jest.fn((_sel, operations: Array<{ text?: string }>) => {
    modelValue = operations?.[0]?.text || "";
  }),
};

const mockEditor = {
  getModel: jest.fn(() => mockModel),
  getValue: jest.fn(() => modelValue),
  addCommand: jest.fn(),
  addAction: jest.fn((action: { id: string; run?: (editor: any) => Promise<void> | void }) => {
    registeredActions.push(action);
  }),
  getAction: jest.fn(() => ({ run: jest.fn(async () => undefined) })),
  getOption: jest.fn(() => false),
  executeEdits: jest.fn((_source: string, edits: Array<{ text?: string }>) => {
    modelValue = edits?.[0]?.text ?? modelValue;
    return true;
  }),
  onDidChangeCursorPosition: jest.fn((listener: typeof cursorPositionListener) => {
    cursorPositionListener = listener;
    return { dispose: jest.fn() };
  }),
  onDidFocusEditorText: jest.fn(() => ({ dispose: jest.fn() })),
  onMouseDown: jest.fn(() => ({ dispose: jest.fn() })),
  onDidChangeCursorSelection: jest.fn(() => ({ dispose: jest.fn() })),
  onDidScrollChange: jest.fn(() => ({ dispose: jest.fn() })),
  onDidLayoutChange: jest.fn(() => ({ dispose: jest.fn() })),
  onDidChangeModelContent: jest.fn((cb: () => void) => {
    changeListeners.push(cb);
    return { dispose: jest.fn() };
  }),
  deltaDecorations: jest.fn(() => []),
  getTopForLineNumber: jest.fn(() => 0),
  getScrollTop: jest.fn(() => 0),
  getScrollHeight: jest.fn(() => 500),
  getLayoutInfo: jest.fn(() => ({ height: 300 })),
  getPosition: jest.fn(() => ({ lineNumber: 1, column: 1 })),
  setPosition: jest.fn(),
  revealLineInCenter: jest.fn(),
  focus: jest.fn(),
  layout: jest.fn(),
  updateOptions: jest.fn(),
};

class MockRange {
  constructor(
    public startLineNumber: number,
    public startColumn: number,
    public endLineNumber: number,
    public endColumn: number,
  ) {}
}

class MockEmitter<T = void> {
  private listeners: Array<(value: T) => void> = [];
  event = (listener: (value: T) => void) => {
    this.listeners.push(listener);
    return { dispose: jest.fn() };
  };
  fire = (value?: T) => {
    this.listeners.forEach((listener) => listener(value as T));
  };
  dispose = jest.fn();
}

const registeredCommands: Record<string, (accessor: unknown, ...args: any[]) => void> = {};
const registeredCodeLensProviders: Array<{ selector: any; provider: any }> = [];

const mockMonaco = {
  editor: {
    defineTheme: jest.fn(),
    setModelLanguage: jest.fn(),
    setTheme: jest.fn(),
    setModelMarkers: jest.fn(),
    OverviewRulerLane: { Right: 4, Full: 7 },
    MinimapPosition: { Gutter: 2, Inline: 1 },
    MarkerSeverity: { Error: 8, Warning: 4, Info: 2, Hint: 1 },
    EditorOption: { readOnly: 104 },
    getEditors: jest.fn(() => [mockEditor]),
    getModels: jest.fn(() => [mockModel]),
    onDidCreateModel: jest.fn(() => ({ dispose: jest.fn() })),
    onWillDisposeModel: jest.fn(() => ({ dispose: jest.fn() })),
    registerCommand: jest.fn((id: string, handler: (accessor: unknown, ...args: any[]) => void) => {
      registeredCommands[id] = handler;
      return { dispose: jest.fn() };
    }),
  },
  Emitter: MockEmitter,
  KeyMod: { CtrlCmd: 1, Shift: 2, Alt: 4 },
  KeyCode: { KeyY: 1, KeyN: 2, F7: 3, KeyZ: 4, KeyO: 5, Insert: 6, KeyS: 7 },
  Uri: {
    parse: jest.fn((value: string) => ({ toString: () => value })),
  },
  Range: MockRange,
  languages: {
    getLanguages: jest.fn(() => []),
    register: jest.fn(),
    registerDefinitionProvider: jest.fn((language: string, provider: any) => {
      registeredDefinitionProviders.push({ language, provider });
      return { dispose: jest.fn() };
    }),
    registerDeclarationProvider: jest.fn((language: string, provider: any) => {
      registeredDeclarationProviders.push({ language, provider });
      return { dispose: jest.fn() };
    }),
    registerCodeLensProvider: jest.fn((selector: any, provider: any) => {
      registeredCodeLensProviders.push({ selector, provider });
      return { dispose: jest.fn() };
    }),
    setLanguageConfiguration: jest.fn(),
    setMonarchTokensProvider: jest.fn(),
  },
};

jest.mock("@monaco-editor/react", () => {
  const ReactLocal = require("react");

  class MockMonacoEditor extends ReactLocal.Component {
    componentDidMount() {
      const props = this.props as any;
      props.beforeMount?.(mockMonaco);
      props.onMount?.(mockEditor, mockMonaco);
    }

    render() {
      return <div data-testid="monaco-editor" />;
    }
  }

  return {
    __esModule: true,
    default: MockMonacoEditor,
    DiffEditor: () => <div data-testid="monaco-diff-editor" />,
    useMonaco: () => mockMonaco,
  };
});

jest.mock("monaco-editor", () => ({}));
jest.mock("../src/components/icons", () => ({ CheckMark: "CheckMark" }));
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
  Events: {
    FILE_OPEN: "file:open",
    OPEN_FILE_BY_PATH: "ui:file:open_by_path",
    EDITOR_SCROLL_TO_LINE: "editor:scroll_to_line",
    EDITOR_ALERT: "editor:alert",
  },
}));
jest.mock("../src/components/Alert", () => () => null);
jest.mock("../src/containers/RateLimitMessage", () => () => null);

jest.mock("../src/library/agentApi", () => ({
  resolveApiUrl: (apiPath: string) => apiPath,
  agentHeaders: () => ({ "X-Desktop-Token": "desktop-secret" }),
  initDesktopConnection: jest.fn(async () => undefined),
}));

jest.mock("../src/components/LazySyntaxHighlighter", () => ({
  __esModule: true,
  default: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="lazy-syntax">{children}</div>
  ),
}));

jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="react-markdown">{children}</div>
  ),
}));

Object.defineProperty(window, "getComputedStyle", {
  value: () => ({
    getPropertyValue: () => "11",
  }),
});

(global as any).ResizeObserver = class {
  observe() {}
  disconnect() {}
};

import CodeEditor from "../src/containers/CodeEditor";

const baseProps = {
  language: { label: "TypeScript", value: "typescript", compilerId: null, mode: null },
  onSelectLanguage: jest.fn(),
  isRateLimited: false,
  diffs: [],
  code: ["const value = 1;"],
  onChange: jest.fn(),
  onSaveFile: jest.fn(async () => undefined),
};

describe("CodeEditor LSP sync", () => {
  let container: HTMLDivElement;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    changeListeners.length = 0;
    cursorPositionListener = null;
    registeredActions.length = 0;
    registeredDefinitionProviders.length = 0;
    registeredDeclarationProviders.length = 0;
    modelValue = "const value = 1;";

    container = document.createElement("div");
    document.body.appendChild(container);

    fetchMock = jest.fn(async (input: string) => {
      if (typeof input === "string" && input.includes("/api/git/file-diff")) {
        return {
          ok: true,
          json: async () => ({ hunks: [] }),
        } as Response;
      }

      if (typeof input === "string" && input.includes("/api/agent/lsp/diagnostics")) {
        return {
          ok: true,
          json: async () => ({ success: true, diagnostics: [] }),
        } as Response;
      }

      if (typeof input === "string" && input.includes("/api/agent/lsp/definition")) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            locations: [
              {
                filePath: "src/other.ts",
                uri: "file:///Users/test/project/src/other.ts",
                line: 10,
                character: 5,
              },
            ],
          }),
        } as Response;
      }

      if (typeof input === "string" && input.includes("/api/agent/lsp/declaration")) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            locations: [
              {
                filePath: "src/declaration.ts",
                uri: "file:///Users/test/project/src/declaration.ts",
                line: 7,
                character: 2,
              },
            ],
          }),
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({ success: true }),
      } as Response;
    });

    global.fetch = fetchMock as any;
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it("opens LSP documents and sends debounced didChange updates", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          currentFile={{
            path: "src/example.ts",
            name: "example.ts",
          }}
        />,
        container,
      );
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent/lsp/document/open",
      expect.objectContaining({ method: "POST" }),
    );

    modelValue = "const value = 2;";
    await act(async () => {
      changeListeners.forEach((listener) => listener());
      jest.advanceTimersByTime(300);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent/lsp/document/change",
      expect.objectContaining({ method: "POST" }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent/lsp/diagnostics",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("defers active-line decorations after a cursor click", async () => {
    modelValue = "const value = 1;\nconst other = 2;";
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          code={modelValue.split("\n")}
          currentFile={{ path: "src/example.ts", name: "example.ts" }}
        />,
        container,
      );
    });

    expect(cursorPositionListener).not.toBeNull();
    const decorationCallsBeforeClick = mockEditor.deltaDecorations.mock.calls.length;

    act(() => {
      cursorPositionListener?.({ position: { lineNumber: 2, column: 2 } });
    });

    expect(mockEditor.deltaDecorations).toHaveBeenCalledTimes(decorationCallsBeforeClick);

    act(() => {
      jest.advanceTimersByTime(16);
    });

    expect(mockEditor.deltaDecorations.mock.calls.slice(decorationCallsBeforeClick)).toContainEqual([
      expect.any(Array),
      [expect.objectContaining({
        range: expect.objectContaining({ startLineNumber: 2, endLineNumber: 2 }),
        options: expect.objectContaining({
          overviewRuler: expect.objectContaining({ position: mockMonaco.editor.OverviewRulerLane.Full }),
        }),
      })],
    ]);
  });

  it("defers inline blame decoration clearing until after model content dispatch", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          currentFile={{
            path: "src/example.ts",
            name: "example.ts",
          }}
        />,
        container,
      );
    });

    const decorationCallsBeforeEdit = mockEditor.deltaDecorations.mock.calls.length;
    let decorationCallsDuringEdit = -1;

    act(() => {
      changeListeners.forEach((listener) => listener());
      decorationCallsDuringEdit = mockEditor.deltaDecorations.mock.calls.length;
    });

    expect(decorationCallsDuringEdit).toBe(decorationCallsBeforeEdit);

    await act(async () => {
      jest.runAllTicks();
      await Promise.resolve();
    });

    expect(mockEditor.deltaDecorations.mock.calls.length).toBeGreaterThan(
      decorationCallsBeforeEdit,
    );
  });

  it("uses the Monaco definition provider for LSP go to definition", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          currentFile={{
            path: "src/example.ts",
            name: "example.ts",
          }}
        />,
        container,
      );
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(registeredActions.find((action) => action.id === "lsp.goToDefinition")).toBeUndefined();
    expect(registeredDefinitionProviders).toHaveLength(1);

    await act(async () => {
      await registeredDefinitionProviders[0]?.provider.provideDefinition(
        mockModel,
        { lineNumber: 1, column: 1 },
      );
      jest.advanceTimersByTime(250);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent/lsp/definition",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("opens the target file for LSP go to declaration", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          currentFile={{
            path: "src/example.ts",
            name: "example.ts",
          }}
        />,
        container,
      );
    });

    await act(async () => {
      await Promise.resolve();
    });

    const declarationAction = registeredActions.find((action) => action.id === "lsp.goToDeclaration");
    expect(declarationAction).toBeDefined();

    await act(async () => {
      await declarationAction?.run?.(mockEditor as any);
      jest.advanceTimersByTime(250);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent/lsp/declaration",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("registers Monaco definition and declaration providers backed by LSP", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor
          {...baseProps}
          currentFile={{
            path: "src/example.ts",
            name: "example.ts",
          }}
        />,
        container,
      );
    });

    expect(registeredDefinitionProviders).toHaveLength(1);
    expect(registeredDeclarationProviders).toHaveLength(1);

    await act(async () => {
      await registeredDefinitionProviders[0]?.provider.provideDefinition(
        mockModel,
        { lineNumber: 1, column: 1 },
      );
      await registeredDeclarationProviders[0]?.provider.provideDeclaration(
        mockModel,
        { lineNumber: 1, column: 1 },
      );
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent/lsp/definition",
      expect.objectContaining({ method: "POST" }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/agent/lsp/declaration",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
