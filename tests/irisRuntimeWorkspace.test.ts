import type { Monaco } from "@monaco-editor/react";
import type * as M from "monaco-editor";
import type { MonacoOptions } from "@4onstudios/iris-extensions/adapters/monaco";
import type { HostServices } from "@4onstudios/iris-extensions/host";

let mockMonacoOptions: MonacoOptions;
let mockServices: HostServices;
const mockInvoke = jest.fn();

jest.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => mockInvoke(...args) }));

jest.mock("@4onstudios/iris-extensions/adapters/monaco", () => ({
  createMonacoPorts: (_monaco: Monaco, options: MonacoOptions) => {
    mockMonacoOptions = options;
    return { editor: {}, languages: {}, dispose: () => {} };
  },
}));
jest.mock("@4onstudios/iris-extensions/host", () => ({
  ExtensionHost: class {
    constructor(services: HostServices) { mockServices = services; }
    install() {}
    start() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  },
}));
jest.mock("../src/library/workspaceIdentity", () => ({
  getWorkspaceRoot: () => "/projects/iris",
}));
jest.mock("../src/library/tauri", () => ({ isTauri: () => true }));

import { IrisExtensionRuntime } from "../src/extensions/irisRuntime";
import { eventBus, Events } from "../src/library/eventBus";

const model = (uri: string) => ({
  uri: { toString: () => uri, path: new URL(uri).pathname },
  isDisposed: () => false,
}) as unknown as M.editor.ITextModel;

describe("extension Monaco workspace ports", () => {
  let runtime: IrisExtensionRuntime;
  let models: M.editor.ITextModel[];
  const openFile = jest.fn(async () => {});
  const canEditInactive = jest.fn(() => true);

  beforeEach(() => {
    models = [];
    openFile.mockClear();
    canEditInactive.mockClear();
    mockInvoke.mockReset();
    mockInvoke.mockImplementation((command: string) =>
      command === "find_extension_workspace_files"
        ? Promise.resolve(["root.ts", "src/nested/deep.ts"])
        : Promise.resolve(),
    );
    const monaco = {
      Uri: {
        parse: (uri: string) => ({ toString: () => uri, path: new URL(uri).pathname }),
        file: (path: string) => ({ toString: () => `file://${path}` }),
      },
      editor: {
        getModels: () => models,
        onDidCreateModel: () => ({ dispose: () => {} }),
        EditorOption: { readOnly: 1 },
      },
    } as unknown as Monaco;
    runtime = new IrisExtensionRuntime(monaco, openFile, canEditInactive);
  });

  afterEach(async () => {
    await runtime.dispose();
  });

  it("opens the file model rather than a retained diff preview of the same path", async () => {
    models = [
      model("diff-file:///projects/iris/a.ts"),
      model("file:///projects/iris/a.ts"),
    ];
    const selected = await mockMonacoOptions.openDocument(
      "file:///projects/iris/a.ts",
      new AbortController().signal,
    );
    expect(selected).toBe(models[1]);
    expect(openFile).not.toHaveBeenCalled();
  });

  it.each([
    "file:///projects/iris/a.ts?alias",
    "file://localhost/projects/iris/a.ts",
  ])("finds the open document for equivalent URI %s", async (uri) => {
    const canonical = model("file:///projects/iris/a.ts");
    models = [canonical];
    const selected = await mockMonacoOptions.openDocument(uri, new AbortController().signal);
    expect(selected).toBe(canonical);
    expect(openFile).not.toHaveBeenCalled();
  });

  it("resolves an aliased URI when the canonical editor model appears later", async () => {
    const canonical = model("file:///projects/iris/a.ts");
    let onCreate: ((created: M.editor.ITextModel) => void) | undefined;
    const monaco = {
      Uri: {
        parse: (uri: string) => ({ toString: () => uri }),
        file: (path: string) => ({ toString: () => `file://${path}` }),
      },
      editor: {
        getModels: () => models,
        onDidCreateModel: (listener: (created: M.editor.ITextModel) => void) => {
          onCreate = listener;
          return { dispose: jest.fn() };
        },
        EditorOption: { readOnly: 1 },
      },
    } as unknown as Monaco;
    await runtime.dispose();
    runtime = new IrisExtensionRuntime(monaco, openFile, canEditInactive);
    const opened = mockMonacoOptions.openDocument(
      "file://localhost/projects/iris/a.ts?alias",
      new AbortController().signal,
    );
    await Promise.resolve();
    expect(onCreate).toBeDefined();
    onCreate?.(canonical);
    await expect(opened).resolves.toBe(canonical);
    expect(openFile).toHaveBeenCalledWith("/projects/iris/a.ts");
  });

  it.each([
    "file:///projects/iris/a.ts?alias",
    "file://localhost/projects/iris/a.ts",
  ])("refuses direct writes to an open document through equivalent URI %s", async (uri) => {
    models = [model("file:///projects/iris/a.ts")];
    await expect(mockServices.workspace.writeFile(
      "iris.document-info",
      uri,
      new Uint8Array([1]),
      new AbortController().signal,
    )).rejects.toThrow("Close the file in the editor");
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it("uses tab writability for an inactive model but respects attached editor readonly", () => {
    const inactive = model("file:///projects/iris/a.ts");
    expect(mockMonacoOptions.canEdit(inactive)).toBe(true);
    expect(canEditInactive).toHaveBeenCalledWith(inactive);
    runtime.attachEditor({
      getModel: () => inactive,
      getOption: () => true,
      onDidFocusEditorText: () => ({ dispose: () => {} }),
      onDidDispose: () => ({ dispose: () => {} }),
    } as unknown as M.editor.IStandaloneCodeEditor);
    expect(mockMonacoOptions.canEdit(inactive)).toBe(false);
  });

  it("releases editor listeners when the runtime closes or the editor is disposed", async () => {
    const focusDispose = jest.fn();
    const editorDispose = jest.fn();
    let onEditorDispose: (() => void) | undefined;
    const editor = {
      onDidFocusEditorText: jest.fn(() => ({ dispose: focusDispose })),
      onDidDispose: jest.fn((listener: () => void) => {
        onEditorDispose = listener;
        return { dispose: editorDispose };
      }),
    } as unknown as M.editor.IStandaloneCodeEditor;

    runtime.attachEditor(editor);
    runtime.attachEditor(editor);
    expect(editor.onDidFocusEditorText).toHaveBeenCalledTimes(1);
    onEditorDispose?.();
    expect(focusDispose).toHaveBeenCalledTimes(1);
    expect(editorDispose).toHaveBeenCalledTimes(1);

    const secondFocusDispose = jest.fn();
    const secondEditorDispose = jest.fn();
    const persistentEditor = {
      onDidFocusEditorText: () => ({ dispose: secondFocusDispose }),
      onDidDispose: () => ({ dispose: secondEditorDispose }),
    } as unknown as M.editor.IStandaloneCodeEditor;
    runtime.attachEditor(persistentEditor);
    await runtime.dispose();
    expect(secondFocusDispose).toHaveBeenCalledTimes(1);
    expect(secondEditorDispose).toHaveBeenCalledTimes(1);
    expect(focusDispose).toHaveBeenCalledTimes(1);
  });

  it("enumerates through the authorized backend and converts relative paths to file URIs", async () => {
    const result = await mockServices.workspace.findFiles(
      "iris.document-info",
      "**/*.ts",
      new AbortController().signal,
    );
    expect(result).toEqual(["file:///projects/iris/root.ts", "file:///projects/iris/src/nested/deep.ts"]);
    expect(mockInvoke.mock.calls).toEqual([
      ["authorize_extension_workspace", { expectedRoot: "/projects/iris" }],
      ["find_extension_workspace_files", { pattern: "**/*.ts" }],
    ]);
  });

  it("forwards workspace-scoped editor saves and tool mutations to extension subscribers", async () => {
    const changes: Array<readonly { uri: string; type: string }[]> = [];
    const subscription = mockServices.workspace.onDidChangeFiles("iris.document-info")((batch) => changes.push(batch));
    eventBus.emit(Events.FILE_SAVE, { path: "/projects/iris/a.ts" });
    eventBus.emit(Events.WORKSPACE_FILES_CHANGED, { path: "/projects/iris/b.ts", tool: "writeFile" });
    eventBus.emit(Events.WORKSPACE_FILES_CHANGED, { path: "/projects/iris/deleted.ts", tool: "deleteFile" });
    eventBus.emit(Events.WORKSPACE_FILES_CHANGED, { path: "/projects/iris/mastra-deleted.ts", tool: "mastra_workspace_delete" });
    eventBus.emit(Events.WORKSPACE_FILES_CHANGED, { path: null, tool: "writeFile" });
    eventBus.emit(Events.FILE_SAVE, { path: "/projects/other/secret.ts" });
    expect(changes).toEqual([
      [{ uri: "file:///projects/iris/a.ts", type: "changed" }],
      [{ uri: "file:///projects/iris/b.ts", type: "changed" }],
      [{ uri: "file:///projects/iris/deleted.ts", type: "deleted" }],
      [{ uri: "file:///projects/iris/mastra-deleted.ts", type: "deleted" }],
      [{ uri: "file:///projects/iris", type: "changed" }],
    ]);
    subscription.dispose();
    await runtime.dispose();
    eventBus.emit(Events.FILE_SAVE, { path: "/projects/iris/after-close.ts" });
    expect(changes).toHaveLength(5);
  });
});
