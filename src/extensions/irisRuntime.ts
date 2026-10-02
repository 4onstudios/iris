import type { Monaco } from "@monaco-editor/react";
import type * as M from "monaco-editor";
import { invoke } from "@tauri-apps/api/core";
import { ExtensionHost } from "@4onstudios/iris-extensions/host";
import { createMonacoPorts } from "@4onstudios/iris-extensions/adapters/monaco";
import { Emitter } from "@4onstudios/iris-extensions";
import type { FileChange, Json } from "@4onstudios/iris-extensions";
import type { HostServices } from "@4onstudios/iris-extensions/host";
import { eventBus, Events } from "../library/eventBus";
import { getWorkspaceRoot } from "../library/workspaceIdentity";
import { isTauri } from "../library/tauri";
import { manifest as exampleManifest } from "./sampleExtension";
import { IrisTerminalPort } from "./terminalPort";
import { workspaceFilePath } from "./workspaceUri";
import { toFileUri } from "../library/monacoFileUri";

export type OpenFile = (path: string) => Promise<void>;
export type CanEditInactiveModel = (model: M.editor.ITextModel) => boolean;

function folder(): string {
  const root = getWorkspaceRoot({ allowVirtualRoot: false });
  if (!root) throw new Error("Open a desktop workspace first");
  return root;
}

function requireDesktop(): void {
  if (!isTauri()) throw new Error("Workspace file access requires the desktop app");
}

const runtimeListeners = new Set<() => void>();
let runtime: IrisExtensionRuntime | undefined;
export function getIrisExtensionRuntime(): IrisExtensionRuntime | undefined {
  return runtime;
}
export function onIrisExtensionRuntime(listener: () => void): () => void {
  runtimeListeners.add(listener);
  return () => runtimeListeners.delete(listener);
}

export class IrisExtensionRuntime {
  readonly host: ExtensionHost;
  readonly terminalPort = new IrisTerminalPort();
  private readonly changed = new Emitter<readonly FileChange[]>();
  private readonly unsubscribeFileEvents: Array<() => void>;
  private readonly monacoPorts: ReturnType<typeof createMonacoPorts>;
  private readonly editors = new Set<M.editor.IStandaloneCodeEditor>();
  private readonly editorSubscriptions = new Map<M.editor.IStandaloneCodeEditor, M.IDisposable[]>();
  private focused?: M.editor.IStandaloneCodeEditor;
  private openFile: OpenFile;
  private canEditInactiveModel: CanEditInactiveModel;
  private workspaceAuthorization?: { root: string; promise: Promise<void> };

  constructor(monaco: Monaco, openFile: OpenFile, canEditInactiveModel: CanEditInactiveModel) {
    this.openFile = openFile;
    this.canEditInactiveModel = canEditInactiveModel;
    const forwardFileChange = (data: unknown, allowUnknownPath: boolean) => {
      if (!data || typeof data !== "object" || !("path" in data)) return;
      const root = getWorkspaceRoot({ allowVirtualRoot: false });
      if (!root) return;
      const path = typeof data.path === "string"
        ? data.path
        : allowUnknownPath && data.path === null ? root : undefined;
      if (!path) return;
      const uri = toFileUri(path);
      try {
        workspaceFilePath(uri, root);
      } catch {
        return;
      }
      const type = "tool" in data &&
        (data.tool === "deleteFile" || data.tool === "mastra_workspace_delete")
        ? "deleted"
        : "changed";
      this.changed.fire([{ uri, type }]);
    };
    this.unsubscribeFileEvents = [
      eventBus.subscribe(Events.FILE_SAVE, (data) => forwardFileChange(data, false)),
      eventBus.subscribe(Events.WORKSPACE_FILES_CHANGED, (data) => forwardFileChange(data, true)),
    ];
    const report = (error: unknown) => console.error("[extensions]", error);
    const active = () => {
      if (this.focused && this.editors.has(this.focused) && !this.focused.getModel()?.isDisposed()) {
        return this.focused;
      }
      return [...this.editors].find((editor) => !editor.getModel()?.isDisposed());
    };
    const findModel = (path: string) => {
      const wanted = monaco.Uri.file(path).toString();
      return monaco.editor.getModels().find((model: M.editor.ITextModel) =>
        model.uri.toString() === wanted,
      );
    };
    this.monacoPorts = createMonacoPorts(monaco, {
      getActiveEditor: active,
      canEdit: (model) => {
        const editor = [...this.editors].find((candidate) => candidate.getModel() === model);
        return editor
          ? !editor.getOption(monaco.editor.EditorOption.readOnly)
          : this.canEditInactiveModel(model);
      },
      onError: report,
      openDocument: async (uri, signal) => {
        const path = workspaceFilePath(uri, folder());
        const canonicalUri = monaco.Uri.file(path).toString();
        if (!findModel(path)) await this.openFile(path);
        const existing = findModel(path);
        if (existing) return existing;
        return await new Promise<M.editor.ITextModel>((resolve, reject) => {
          const deadline = window.setTimeout(() => {
            subscription.dispose();
            signal.removeEventListener("abort", abort);
            reject(new Error(`Editor did not open ${uri}`));
          }, 5_000);
          const finish = (model?: M.editor.ITextModel) => {
            if (!model) return;
            window.clearTimeout(deadline);
            subscription.dispose();
            signal.removeEventListener("abort", abort);
            resolve(model);
          };
          const abort = () => {
            window.clearTimeout(deadline);
            subscription.dispose();
            reject(signal.reason ?? new Error("Cancelled"));
          };
          const subscription = monaco.editor.onDidCreateModel((model: M.editor.ITextModel) => {
            if (model.uri.toString() === canonicalUri) finish(model);
          });
          signal.addEventListener("abort", abort, { once: true });
          finish(findModel(path));
          if (signal.aborted) abort();
        });
      },
    });

    const services: HostServices = {
      editor: this.monacoPorts.editor,
      languages: this.monacoPorts.languages,
      terminals: this.terminalPort,
      workspace: {
        getFolders: async () => {
          const root = folder();
          return [{ uri: monaco.Uri.file(root).toString(), name: root.split(/[/\\]/).pop() || root }];
        },
        readFile: async (_caller, uri, signal) => {
          requireDesktop();
          const root = folder();
          const path = workspaceFilePath(uri, root);
          if (signal.aborted) throw signal.reason;
          await this.authorizeWorkspace(root);
          if (signal.aborted) throw signal.reason;
          return new Uint8Array(
            await invoke<number[]>("read_extension_workspace_file", {
              path,
            }),
          );
        },
        writeFile: async (_caller, uri, bytes, signal) => {
          requireDesktop();
          const root = folder();
          const path = workspaceFilePath(uri, root);
          if (findModel(path)) {
            throw new Error("Close the file in the editor before writing it directly; use editor.applyEdits for open documents");
          }
          if (signal.aborted) throw signal.reason;
          await this.authorizeWorkspace(root);
          if (signal.aborted) throw signal.reason;
          await invoke("write_extension_workspace_file", {
            path,
            bytes: Array.from(bytes),
          });
          eventBus.emit(Events.WORKSPACE_FILES_CHANGED, { path, tool: "writeFile" });
        },
        findFiles: async (_caller, pattern, signal) => {
          requireDesktop();
          if (!/^[\w./*-]+$/.test(pattern) || pattern.includes("..")) {
            throw new Error("Unsupported file glob");
          }
          const root = folder();
          if (signal.aborted) throw signal.reason;
          await this.authorizeWorkspace(root);
          if (signal.aborted) throw signal.reason;
          const relativePaths = await invoke<string[]>("find_extension_workspace_files", { pattern });
          if (signal.aborted) throw signal.reason;
          return relativePaths.map((path) =>
            monaco.Uri.file(`${root.replace(/[/\\]$/, "")}/${path}`).toString(),
          );
        },
        onDidChangeFiles: () => this.changed.event,
      },
      storage: {
        get: async (id, scope, key) => {
          const storageKey = JSON.stringify(["iris.extension", id, scope, scope === "workspace" ? folder() : "", key]);
          const value = localStorage.getItem(storageKey);
          return value === null ? undefined : JSON.parse(value) as Json;
        },
        update: async (id, scope, key, value) => {
          const storageKey = JSON.stringify(["iris.extension", id, scope, scope === "workspace" ? folder() : "", key]);
          if (value === undefined) localStorage.removeItem(storageKey);
          else localStorage.setItem(storageKey, JSON.stringify(value));
        },
      },
      window: {
        showMessage: async (_id, message) => { eventBus.emit(Events.EDITOR_ALERT, message); },
        showQuickPick: async (_id, items, placeholder) => {
          const answer = window.prompt(`${placeholder || "Choose an item"}\n${items.map((item, index) => `${index + 1}. ${item.label}`).join("\n")}`);
          const index = Number(answer) - 1;
          return Number.isInteger(index) ? items[index]?.id : undefined;
        },
        createOutputChannel: (id, name) => {
          const lines: string[] = [];
          return {
            appendLine(line: string) { lines.push(line); console.info(`[${id}: ${name}]`, line); },
            clear() { lines.length = 0; },
            show() { eventBus.emit(Events.EDITOR_ALERT, lines.join("\n") || `${name}: no output`); },
            dispose() { lines.length = 0; },
          };
        },
      },
      log: (id, level, message, error) => console[level](`[extension:${id}] ${message}`, error),
    };
    this.host = new ExtensionHost(services);
    this.host.install({
      manifest: exampleManifest,
      load: () => import("./sampleExtension").then(({ default: extension }) => extension),
      trust: "trusted",
      grant: { permissions: ["editor.read", "terminal.create"], agentIds: [], commandIds: [] },
    });
    void this.host.start().catch(report);
  }

  setOpenFile(openFile: OpenFile): void { this.openFile = openFile; }
  setCanEditInactiveModel(canEditInactiveModel: CanEditInactiveModel): void {
    this.canEditInactiveModel = canEditInactiveModel;
  }

  private authorizeWorkspace(root: string): Promise<void> {
    const pending = this.workspaceAuthorization;
    if (pending) {
      if (pending.root === root) return pending.promise;
      return pending.promise.catch(() => undefined).then(() => this.authorizeWorkspace(root));
    }

    const promise = invoke<void>("authorize_extension_workspace", { expectedRoot: root }).finally(() => {
      if (this.workspaceAuthorization?.promise === promise) this.workspaceAuthorization = undefined;
    });
    this.workspaceAuthorization = { root, promise };
    return promise;
  }

  attachEditor(editor: M.editor.IStandaloneCodeEditor): void {
    if (this.editorSubscriptions.has(editor)) return;
    this.editors.add(editor);
    this.focused = editor;
    const focus = editor.onDidFocusEditorText(() => { this.focused = editor; });
    const disposed = editor.onDidDispose(() => {
      this.editorSubscriptions.get(editor)?.forEach((subscription) => subscription.dispose());
      this.editorSubscriptions.delete(editor);
      this.editors.delete(editor);
      if (this.focused === editor) this.focused = undefined;
    });
    this.editorSubscriptions.set(editor, [focus, disposed]);
  }

  async dispose(): Promise<void> {
    if (runtime === this) runtime = undefined;
    this.unsubscribeFileEvents.forEach((unsubscribe) => unsubscribe());
    this.changed.dispose();
    runtimeListeners.forEach((listener) => listener());
    this.terminalPort.disposeAll();
    for (const subscriptions of this.editorSubscriptions.values()) {
      subscriptions.forEach((subscription) => subscription.dispose());
    }
    this.editorSubscriptions.clear();
    this.editors.clear();
    this.focused = undefined;
    await this.host.close();
    this.monacoPorts.dispose();
  }
}

export function mountIrisExtensionRuntime(
  monaco: Monaco,
  editor: M.editor.IStandaloneCodeEditor,
  openFile: OpenFile,
  canEditInactiveModel: CanEditInactiveModel,
): IrisExtensionRuntime {
  const mounted = initializeIrisExtensionRuntime(monaco, openFile, canEditInactiveModel);
  mounted.attachEditor(editor);
  return mounted;
}

export function initializeIrisExtensionRuntime(
  monaco: Monaco,
  openFile: OpenFile,
  canEditInactiveModel: CanEditInactiveModel,
): IrisExtensionRuntime {
  if (!runtime) {
    runtime = new IrisExtensionRuntime(monaco, openFile, canEditInactiveModel);
    runtimeListeners.forEach((listener) => listener());
  }
  runtime.setOpenFile(openFile);
  runtime.setCanEditInactiveModel(canEditInactiveModel);
  return runtime;
}
