/**
 * @jest-environment jsdom
 *
 * Exercises the merge-conflict navigator's React lifecycle end to end by
 * actually mounting `CodeEditor` (unlike `mergeConflictCodeLens.test.ts`,
 * which deliberately avoids mounting React and only tests the parser /
 * Monaco CodeLens provider in isolation). Covers: conflict count display,
 * previous/next wraparound navigation, and the navigator clearing/resetting
 * both when a conflict is resolved (content edited to remove markers) and
 * when the file/model switches.
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const changeListeners: Array<() => void> = [];
let modelValue = "";

const CONFLICT_TEXT = [
  "before",
  "<<<<<<< HEAD",
  "current a",
  "=======",
  "incoming a",
  ">>>>>>> branch",
  "middle",
  "<<<<<<< HEAD",
  "current b",
  "=======",
  "incoming b",
  ">>>>>>> branch",
  "after",
].join("\n");

const RESOLVED_TEXT = ["before", "current a", "middle", "current b", "after"].join("\n");

const mockModel = {
  uri: { toString: () => "file:///conflict.ts" },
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
  pushEditOperations: jest.fn(),
};

const mockEditor = {
  getModel: jest.fn(() => mockModel),
  getValue: jest.fn(() => modelValue),
  addCommand: jest.fn(),
  addAction: jest.fn(() => ({ dispose: jest.fn() })),
  getAction: jest.fn(() => ({ run: jest.fn(async () => undefined) })),
  getOption: jest.fn(() => false),
  executeEdits: jest.fn(() => true),
  onDidChangeCursorPosition: jest.fn(() => ({ dispose: jest.fn() })),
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
    registerCommand: jest.fn(() => ({ dispose: jest.fn() })),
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
    registerDefinitionProvider: jest.fn(() => ({ dispose: jest.fn() })),
    registerDeclarationProvider: jest.fn(() => ({ dispose: jest.fn() })),
    registerCodeLensProvider: jest.fn(() => ({ dispose: jest.fn() })),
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
  Events: {},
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
  code: [CONFLICT_TEXT],
  onChange: jest.fn(),
  onSaveFile: jest.fn(async () => undefined),
};

describe("CodeEditor merge-conflict navigator", () => {
  let container: HTMLDivElement;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    changeListeners.length = 0;
    modelValue = CONFLICT_TEXT;

    container = document.createElement("div");
    document.body.appendChild(container);

    fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({ success: true }) } as Response));
    global.fetch = fetchMock as any;
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  const getNavigator = () => container.querySelector(".merge-conflict-navigator");
  const getCount = () => container.querySelector(".merge-conflict-navigator-count")?.textContent;

  it("shows the conflict count and navigates with wraparound", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor {...baseProps} currentFile={{ path: "src/conflict.ts", name: "conflict.ts" }} />,
        container,
      );
    });

    expect(getNavigator()).not.toBeNull();
    expect(getCount()).toBe("1 of 2 Conflicts");

    const nextButton = container.querySelector(
      ".merge-conflict-navigator-button[title='Next Conflict']",
    ) as HTMLButtonElement;
    const prevButton = container.querySelector(
      ".merge-conflict-navigator-button[title='Previous Conflict']",
    ) as HTMLButtonElement;
    expect(nextButton).not.toBeNull();
    expect(prevButton).not.toBeNull();

    await act(async () => {
      nextButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(getCount()).toBe("2 of 2 Conflicts");

    // Wraps back around to the first conflict.
    await act(async () => {
      nextButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(getCount()).toBe("1 of 2 Conflicts");

    // Wraps backward to the last conflict.
    await act(async () => {
      prevButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(getCount()).toBe("2 of 2 Conflicts");

    expect(mockEditor.setPosition).toHaveBeenCalled();
    expect(mockEditor.revealLineInCenter).toHaveBeenCalled();
  });

  it("clears the navigator once conflict markers are resolved via an edit", async () => {
    await act(async () => {
      ReactDOM.render(
        <CodeEditor {...baseProps} currentFile={{ path: "src/conflict.ts", name: "conflict.ts" }} />,
        container,
      );
    });

    expect(getNavigator()).not.toBeNull();

    modelValue = RESOLVED_TEXT;
    await act(async () => {
      changeListeners.forEach((listener) => listener());
    });

    expect(getNavigator()).toBeNull();
  });

  it("resets the navigator when switching to a conflict-free file", async () => {
    const { rerender } = { rerender: (ui: React.ReactElement) => ReactDOM.render(ui, container) };

    await act(async () => {
      ReactDOM.render(
        <CodeEditor {...baseProps} currentFile={{ path: "src/conflict.ts", name: "conflict.ts" }} />,
        container,
      );
    });

    expect(getNavigator()).not.toBeNull();
    expect(getCount()).toBe("1 of 2 Conflicts");

    modelValue = "no conflicts here";
    await act(async () => {
      rerender(
        <CodeEditor
          {...baseProps}
          code={["no conflicts here"]}
          currentFile={{ path: "src/clean.ts", name: "clean.ts" }}
        />,
      );
    });

    expect(getNavigator()).toBeNull();
  });
});
