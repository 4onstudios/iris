/**
 * @jest-environment jsdom
 *
 * Behavioral tests for the merge-conflict CodeLens provider's editing path:
 * command registration, lens/decoration generation, all three resolutions,
 * read-only handling, split-view editor targeting, and conflicts at EOF.
 * These exercise `registerMergeConflictCodeLensProvider` and the commands it
 * registers directly against a minimal fake Monaco namespace, without
 * mounting a React component.
 */
import {
  registerMergeConflictCodeLensProvider,
  notifyMergeConflictThemeChanged,
  __resetMergeConflictCommandsForTests,
} from "../src/library/mergeConflictCodeLens";

type Disposable = { dispose: () => void };

class FakeModel {
  private lines: string[];
  public deltaDecorations = jest.fn((_old: string[], decorations: unknown[]) =>
    decorations.map((_d, i) => `deco-${i}`),
  );
  private changeListeners: Array<() => void> = [];

  constructor(
    public readonly uriString: string,
    initialValue: string,
  ) {
    this.lines = initialValue.split("\n");
  }

  uri = { toString: () => this.uriString };

  getValue = () => this.lines.join("\n");
  getLineCount = () => this.lines.length;
  getLineMaxColumn = (line: number) => (this.lines[line - 1]?.length ?? 0) + 1;
  isDisposed = () => false;

  onDidChangeContent = (cb: () => void): Disposable => {
    this.changeListeners.push(cb);
    return { dispose: () => {} };
  };

  /** Test helper mirroring the subset of executeEdits behavior this module relies on:
   * splices `text` into the document at the character offset implied by the
   * given line/column range (1-based lines, 1-based columns), operating on
   * the raw string rather than a line array so embedded/trailing newlines in
   * `text` are handled exactly like a real Monaco model would.
   */
  applyEdit(
    range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number },
    text: string,
  ) {
    const offsetOf = (line: number, column: number): number => {
      const priorLines = this.lines.slice(0, line - 1);
      // +1 per prior line for the newline character joining it to the next.
      return priorLines.reduce((sum, l) => sum + l.length + 1, 0) + (column - 1);
    };
    const full = this.lines.join("\n");
    const startOffset = offsetOf(range.startLineNumber, range.startColumn);
    const endOffset = offsetOf(range.endLineNumber, range.endColumn);
    const next = full.slice(0, startOffset) + text + full.slice(endOffset);
    this.lines = next.split("\n");
    if (this.lines.length === 0) this.lines = [""];
  }
}

const makeFakeMonaco = () => {
  const commandHandlers = new Map<string, (accessor: unknown, args: unknown) => void>();
  const emitters: Array<{ fire: () => void }> = [];
  const models: FakeModel[] = [];
  const editors: Array<{
    model: FakeModel;
    readOnly: boolean;
    focused: boolean;
    executeEdits: jest.Mock;
  }> = [];

  const monacoNs = {
    editor: {
      registerCommand: (id: string, handler: (accessor: unknown, args: unknown) => void): Disposable => {
        commandHandlers.set(id, handler);
        return { dispose: () => commandHandlers.delete(id) };
      },
      getEditors: () => editors.map((e) => wrapEditor(e)),
      getModels: () => models,
      getModel: (uri: { toString: () => string }) =>
        models.find((m) => m.uriString === uri.toString()) ?? null,
      onDidCreateModel: (): Disposable => ({ dispose: () => {} }),
      onWillDisposeModel: (): Disposable => ({ dispose: () => {} }),
      EditorOption: { readOnly: "readOnly" },
      OverviewRulerLane: { Full: 7 },
      MinimapPosition: { Inline: 1 },
    },
    languages: {
      registerCodeLensProvider: (
        _selector: unknown,
        provider: { provideCodeLenses: (model: FakeModel) => { lenses: Array<{ command?: { id: string } }> } },
      ): Disposable => {
        registeredProvider = provider;
        return { dispose: () => { registeredProvider = null; } };
      },
    },
    Range: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
    Uri: { parse: (s: string) => ({ toString: () => s }) },
    Emitter: class {
      listeners: Array<() => void> = [];
      event = (cb: () => void) => {
        this.listeners.push(cb);
        return { dispose: () => {} };
      };
      fire = () => this.listeners.forEach((l) => l());
      dispose = () => {};
    },
  } as unknown as import("@monaco-editor/react").Monaco;

  let registeredProvider: {
    provideCodeLenses: (model: FakeModel) => { lenses: Array<{ command?: { id: string } }> };
  } | null = null;

  const wrapEditor = (e: {
    model: FakeModel;
    readOnly: boolean;
    focused: boolean;
    executeEdits: jest.Mock;
  }) => ({
    getModel: () => e.model,
    getOption: (_opt: string) => e.readOnly,
    hasWidgetFocus: () => e.focused,
    executeEdits: e.executeEdits,
  });

  const addModel = (uriString: string, value: string) => {
    const model = new FakeModel(uriString, value);
    models.push(model);
    return model;
  };

  const addEditor = (model: FakeModel, opts: { readOnly?: boolean; focused?: boolean } = {}) => {
    const executeEdits = jest.fn((_source: string, edits: Array<{ range: any; text: string }>) => {
      const edit = edits[0];
      model.applyEdit(edit.range, edit.text);
      return true;
    });
    const entry = { model, readOnly: opts.readOnly ?? false, focused: opts.focused ?? false, executeEdits };
    editors.push(entry);
    return entry;
  };

  const invokeCommand = (id: string, args: unknown) => {
    commandHandlers.get(id)?.(undefined, args);
  };

  const getLenses = (model: FakeModel) => registeredProvider?.provideCodeLenses(model).lenses ?? [];

  return { monacoNs, addModel, addEditor, invokeCommand, getLenses };
};

const ACCEPT_CURRENT = "iris.mergeConflict.acceptCurrent";
const ACCEPT_INCOMING = "iris.mergeConflict.acceptIncoming";
const ACCEPT_BOTH = "iris.mergeConflict.acceptBoth";

describe("merge-conflict CodeLens provider (editing path)", () => {
  afterEach(() => {
    __resetMergeConflictCommandsForTests();
  });

  it("generates lenses immediately and defers decoration changes until after provider dispatch", async () => {
    const { monacoNs, addModel, getLenses } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);

    const model = addModel(
      "file:///a.ts",
      ["<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join("\n"),
    );

    const lenses = getLenses(model);
    const commandIds = lenses.map((l) => l.command?.id);
    expect(commandIds).toEqual([ACCEPT_CURRENT, ACCEPT_INCOMING, ACCEPT_BOTH]);
    expect(model.deltaDecorations).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(model.deltaDecorations).toHaveBeenCalled();

    handle.dispose();
  });

  it("returns no lenses and clears decorations when there is no conflict", () => {
    const { monacoNs, addModel, getLenses } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);
    const model = addModel("file:///clean.ts", "just some code\nno conflicts here\n");

    expect(getLenses(model)).toEqual([]);
    // No decorations existed to clear, so deltaDecorations isn't called
    // (clearConflictDecorations only calls it when there are previous ids).
    expect(model.deltaDecorations).not.toHaveBeenCalled();

    handle.dispose();
  });

  it("clears previously-tracked decorations once a conflict is resolved", async () => {
    const { monacoNs, addModel, getLenses } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);
    const model = addModel(
      "file:///resolve-me.ts",
      ["<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join("\n"),
    );

    expect(getLenses(model).length).toBeGreaterThan(0);
    await Promise.resolve();
    expect(model.deltaDecorations).toHaveBeenCalled();
    model.deltaDecorations.mockClear();

    // Simulate the conflict having been resolved (markers removed).
    (model as any)["lines"] = ["current"];
    expect(getLenses(model)).toEqual([]);
    await Promise.resolve();
    expect(model.deltaDecorations).toHaveBeenCalledWith(expect.any(Array), []);

    handle.dispose();
  });

  it("accepts the current change, replacing the block with only current lines", () => {
    const { monacoNs, addModel, addEditor, invokeCommand } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);

    const model = addModel(
      "file:///a.ts",
      ["before", "<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch", "after"].join("\n"),
    );
    addEditor(model, { focused: true });

    invokeCommand(ACCEPT_CURRENT, { modelUri: "file:///a.ts", startLine: 2, endLine: 6 });

    expect(model.getValue()).toBe(["before", "current", "after"].join("\n"));
    handle.dispose();
  });

  it("accepts the incoming change, replacing the block with only incoming lines", () => {
    const { monacoNs, addModel, addEditor, invokeCommand } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);

    const model = addModel(
      "file:///a.ts",
      ["before", "<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch", "after"].join("\n"),
    );
    addEditor(model, { focused: true });

    invokeCommand(ACCEPT_INCOMING, { modelUri: "file:///a.ts", startLine: 2, endLine: 6 });

    expect(model.getValue()).toBe(["before", "incoming", "after"].join("\n"));
    handle.dispose();
  });

  it("accepts both changes, concatenating current then incoming lines", () => {
    const { monacoNs, addModel, addEditor, invokeCommand } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);

    const model = addModel(
      "file:///a.ts",
      ["before", "<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch", "after"].join("\n"),
    );
    addEditor(model, { focused: true });

    invokeCommand(ACCEPT_BOTH, { modelUri: "file:///a.ts", startLine: 2, endLine: 6 });

    expect(model.getValue()).toBe(["before", "current", "incoming", "after"].join("\n"));
    handle.dispose();
  });

  it("resolves a conflict block that runs to EOF without leaving a trailing blank line", () => {
    const { monacoNs, addModel, addEditor, invokeCommand } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);

    const model = addModel(
      "file:///eof.ts",
      ["before", "<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join("\n"),
    );
    addEditor(model, { focused: true });

    invokeCommand(ACCEPT_CURRENT, { modelUri: "file:///eof.ts", startLine: 2, endLine: 6 });

    expect(model.getValue()).toBe(["before", "current"].join("\n"));
    handle.dispose();
  });

  it("does not edit through a read-only editor (executeEdits bypass guard)", () => {
    const { monacoNs, addModel, addEditor, invokeCommand } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);

    const original = ["<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join("\n");
    const model = addModel("file:///readonly.ts", original);
    const entry = addEditor(model, { focused: true, readOnly: true });

    invokeCommand(ACCEPT_CURRENT, { modelUri: "file:///readonly.ts", startLine: 1, endLine: 5 });

    expect(entry.executeEdits).not.toHaveBeenCalled();
    expect(model.getValue()).toBe(original);
    handle.dispose();
  });

  it("targets the focused editor in split view when two panes share a model URI", () => {
    const { monacoNs, addModel, addEditor, invokeCommand } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);

    const original = ["<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join("\n");
    const model = addModel("file:///split.ts", original);
    // Left pane: read-only (e.g. rate-limited). Right pane: writable and focused.
    const readOnlyPane = addEditor(model, { readOnly: true, focused: false });
    const writablePane = addEditor(model, { readOnly: false, focused: true });

    invokeCommand(ACCEPT_INCOMING, { modelUri: "file:///split.ts", startLine: 1, endLine: 5 });

    expect(readOnlyPane.executeEdits).not.toHaveBeenCalled();
    expect(writablePane.executeEdits).toHaveBeenCalledTimes(1);
    expect(model.getValue()).toBe("incoming");
    handle.dispose();
  });

  it("ignores a stale command whose block no longer matches the current content", () => {
    const { monacoNs, addModel, addEditor, invokeCommand } = makeFakeMonaco();
    const handle = registerMergeConflictCodeLensProvider(monacoNs);

    const original = ["<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join("\n");
    const model = addModel("file:///stale.ts", original);
    const entry = addEditor(model, { focused: true });

    // Line numbers don't correspond to any parsed block.
    invokeCommand(ACCEPT_CURRENT, { modelUri: "file:///stale.ts", startLine: 99, endLine: 103 });

    expect(entry.executeEdits).not.toHaveBeenCalled();
    expect(model.getValue()).toBe(original);
    handle.dispose();
  });

  it("shares one registration across multiple handles and only tears down after the last dispose", () => {
    const { monacoNs, addModel, getLenses } = makeFakeMonaco();
    const handleA = registerMergeConflictCodeLensProvider(monacoNs);
    const handleB = registerMergeConflictCodeLensProvider(monacoNs);

    const model = addModel(
      "file:///shared.ts",
      ["<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join("\n"),
    );
    expect(getLenses(model).length).toBeGreaterThan(0);

    handleA.dispose();
    // Provider should still be active for handleB.
    expect(getLenses(model).length).toBeGreaterThan(0);

    handleB.dispose();
  });

  it("keeps a namespace's live registration intact when a second, concurrent Monaco namespace registers", async () => {
    const first = makeFakeMonaco();
    const second = makeFakeMonaco();

    const handleFirst = registerMergeConflictCodeLensProvider(first.monacoNs);
    const modelFirst = first.addModel(
      "file:///first.ts",
      ["<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join("\n"),
    );
    expect(first.getLenses(modelFirst).length).toBeGreaterThan(0);
    await Promise.resolve();

    // Registering against an entirely different Monaco namespace must not
    // dispose the first namespace's still-live provider/commands.
    const handleSecond = registerMergeConflictCodeLensProvider(second.monacoNs);
    const modelSecond = second.addModel(
      "file:///second.ts",
      ["<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join("\n"),
    );
    expect(second.getLenses(modelSecond).length).toBeGreaterThan(0);
    await Promise.resolve();

    // The first namespace's provider must still be live and its commands
    // must still resolve conflicts.
    expect(first.getLenses(modelFirst).length).toBeGreaterThan(0);
    const firstEditor = first.addEditor(modelFirst, { focused: true });
    first.invokeCommand(ACCEPT_CURRENT, { modelUri: "file:///first.ts", startLine: 1, endLine: 5 });
    expect(firstEditor.executeEdits).toHaveBeenCalledTimes(1);
    expect(modelFirst.getValue()).toBe("current");

    handleFirst.dispose();
    handleSecond.dispose();
  });

  it("scopes decoration ids by namespace so disposing one does not clear or misapply another's", async () => {
    const first = makeFakeMonaco();
    const second = makeFakeMonaco();
    const sharedUri = "file:///shared-across-namespaces.ts";
    const conflictText = ["<<<<<<< HEAD", "current", "=======", "incoming", ">>>>>>> branch"].join(
      "\n",
    );

    const handleFirst = registerMergeConflictCodeLensProvider(first.monacoNs);
    const handleSecond = registerMergeConflictCodeLensProvider(second.monacoNs);

    // Both namespaces have their own, distinct model instance that happens
    // to share a URI (e.g. the same file open in two independent Monaco
    // instances/windows).
    const modelFirst = first.addModel(sharedUri, conflictText);
    const modelSecond = second.addModel(sharedUri, conflictText);

    // Trigger decoration creation in both namespaces.
    first.getLenses(modelFirst);
    second.getLenses(modelSecond);
    await Promise.resolve();

    expect(modelFirst.deltaDecorations).toHaveBeenCalled();
    expect(modelSecond.deltaDecorations).toHaveBeenCalled();
    modelFirst.deltaDecorations.mockClear();
    modelSecond.deltaDecorations.mockClear();

    // Disposing the second namespace's registration must only clear
    // decorations it owns (modelSecond) — it must not touch modelFirst's
    // decorations, even though they share a URI.
    handleSecond.dispose();

    expect(modelSecond.deltaDecorations).toHaveBeenCalledWith(expect.any(Array), []);
    expect(modelFirst.deltaDecorations).not.toHaveBeenCalled();

    handleFirst.dispose();
  });

  it("notifyMergeConflictThemeChanged is a no-op when no provider is registered", () => {
    const { monacoNs } = makeFakeMonaco();
    expect(() => notifyMergeConflictThemeChanged(monacoNs)).not.toThrow();
  });
});
