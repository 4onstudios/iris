/**
 * Monaco CodeLens provider for Git merge-conflict markers, mirroring VS
 * Code's "Accept Current Change / Accept Incoming Change / Accept Both
 * Changes / Compare Changes" affordances. Monaco has no built-in merge
 * awareness, so this parses conflict markers itself (see
 * `mergeConflicts.ts`) and resolves them via editor edits.
 *
 * Registered once per Monaco instance (language-agnostic — conflict markers
 * can appear in any text file), disposed on unmount.
 */
import type { Monaco } from "@monaco-editor/react";
import type * as MonacoType from "monaco-editor";
import {
  parseMergeConflicts,
  resolveMergeConflictLines,
  type MergeConflictResolution,
} from "./mergeConflicts";

const ACCEPT_CURRENT_COMMAND_ID = "iris.mergeConflict.acceptCurrent";
const ACCEPT_INCOMING_COMMAND_ID = "iris.mergeConflict.acceptIncoming";
const ACCEPT_BOTH_COMMAND_ID = "iris.mergeConflict.acceptBoth";

type ConflictCommandArgs = {
  modelUri: string;
  startLine: number;
  endLine: number;
};

const resolveConflictInEditor = (
  monacoNs: Monaco,
  args: ConflictCommandArgs,
  resolution: MergeConflictResolution,
) => {
  // Commands run through monaco.editor.registerCommand, which only gives us
  // an accessor — walk all editors to find the one whose model matches,
  // since Monaco doesn't scope commands to a specific editor instance. Split
  // view can open the same file in two panes with the same model URI (and
  // differing read-only state, e.g. only one pane is rate-limited), so among
  // matches prefer whichever editor currently has focus rather than the
  // first match — otherwise an action could silently no-op in the writable
  // pane or edit through the read-only one. Use hasWidgetFocus rather than
  // hasTextFocus: clicking a CodeLens link focuses the lens widget, not the
  // text area, so hasTextFocus would be false for the very pane whose lens
  // was just clicked.
  const editors = monacoNs.editor.getEditors();
  const matchingEditors = editors.filter(
    (candidate: MonacoType.editor.ICodeEditor) =>
      candidate.getModel()?.uri.toString() === args.modelUri,
  );
  const targetEditor =
    matchingEditors.find((candidate: MonacoType.editor.ICodeEditor) => candidate.hasWidgetFocus()) ??
    matchingEditors[0];
  const model = targetEditor?.getModel();
  if (!targetEditor || !model) {
    return;
  }

  // Read-only/rate-limited files disable editing at the editor-options
  // level (see CodeEditor.tsx's `readOnly` option); executeEdits bypasses
  // that, so guard against it explicitly here.
  if (targetEditor.getOption(monacoNs.editor.EditorOption.readOnly)) {
    return;
  }

  const blocks = parseMergeConflicts(model.getValue());
  const block = blocks.find((b) => b.startLine === args.startLine && b.endLine === args.endLine);
  if (!block) {
    // Stale command (model changed since lenses were computed) — ignore.
    return;
  }

  const replacementLines = resolveMergeConflictLines(block, resolution);
  const lineCount = model.getLineCount();
  const hasFollowingLine = block.endLine < lineCount;

  let range: MonacoType.IRange;
  let replacementText: string;

  if (hasFollowingLine) {
    // Extend the edit through the line break after the block so an empty
    // resolution collapses cleanly instead of leaving a blank line; re-add
    // that line break ourselves when there's content to keep.
    range = new monacoNs.Range(block.startLine, 1, block.endLine + 1, 1);
    replacementText = replacementLines.length > 0 ? `${replacementLines.join("\n")}\n` : "";
  } else if (replacementLines.length > 0) {
    // Block runs to EOF but resolves to real content — keep the normal
    // start-of-line..end-of-line range (no trailing line break to manage).
    range = new monacoNs.Range(block.startLine, 1, block.endLine, model.getLineMaxColumn(block.endLine));
    replacementText = replacementLines.join("\n");
  } else if (block.startLine > 1) {
    // Block runs to EOF and resolves to nothing — absorb the line break
    // *before* the block instead, since there's no following one to eat.
    range = new monacoNs.Range(
      block.startLine - 1,
      model.getLineMaxColumn(block.startLine - 1),
      block.endLine,
      model.getLineMaxColumn(block.endLine),
    );
    replacementText = "";
  } else {
    // The conflict block is the entire file content.
    range = new monacoNs.Range(block.startLine, 1, block.endLine, model.getLineMaxColumn(block.endLine));
    replacementText = "";
  }

  targetEditor.executeEdits("merge-conflict-resolution", [
    {
      range,
      text: replacementText,
    },
  ]);
};

// Whole-line background decorations for conflict blocks, VS Code style:
// a "current" (ours/HEAD) color and an "incoming" (theirs) color. Decoration
// ids returned by `model.deltaDecorations` are only meaningful in the
// context of the specific model/Monaco namespace pair that produced them;
// keying by model URI alone previously meant that iterating decorations on
// one namespace's teardown could pick up (and try to resolve/delete) URIs
// that actually belong to a different, still-live namespace — losing the
// ids that namespace needs to remove its own decorations. Nest by namespace
// so each registration only ever sees/clears the models it created
// decorations for.
const modelDecorationIdsByNamespace = new WeakMap<Monaco, Map<string, string[]>>();

const getDecorationIdsForNamespace = (monacoNs: Monaco): Map<string, string[]> => {
  let ids = modelDecorationIdsByNamespace.get(monacoNs);
  if (!ids) {
    ids = new Map();
    modelDecorationIdsByNamespace.set(monacoNs, ids);
  }
  return ids;
};

// Overview ruler/minimap marks need a resolved color string, not a `var(...)`
// reference (Monaco paints them on canvas), so read the current theme's
// computed diff colors at decoration-build time. This re-resolves on every
// refresh (each keystroke/theme toggle), so switching themes updates the
// marks the next time the CodeLens provider recomputes.
const readCssColorVar = (name: string, fallback: string): string => {
  if (typeof document === "undefined") {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
};

const refreshConflictDecorations = (
  monacoNs: Monaco,
  model: MonacoType.editor.ITextModel,
  blocks: ReturnType<typeof parseMergeConflicts>,
) => {
  const modelUri = model.uri.toString();
  const modelDecorationIds = getDecorationIdsForNamespace(monacoNs);
  const previousIds = modelDecorationIds.get(modelUri) ?? [];

  // VS Code marks conflict regions in the overview ruler (the colored strip
  // next to the scrollbar) and the minimap, in addition to inline
  // highlighting, so conflicts anywhere in the file are visible without
  // scrolling to them. Mirror that here, reusing the theme's diff-added
  // (current) and diff-modified (incoming) colors so it adapts to
  // light/dark/custom themes instead of a hardcoded green/blue.
  const currentColor = readCssColorVar("--color-diff-added", "#3FB950");
  const incomingColor = readCssColorVar("--color-diff-modified", "#569CD6");

  const currentOverviewRuler: MonacoType.editor.IModelDecorationOverviewRulerOptions = {
    color: currentColor,
    position: monacoNs.editor.OverviewRulerLane.Full,
  };
  const incomingOverviewRuler: MonacoType.editor.IModelDecorationOverviewRulerOptions = {
    color: incomingColor,
    position: monacoNs.editor.OverviewRulerLane.Full,
  };
  const currentMinimap: MonacoType.editor.IModelDecorationMinimapOptions = {
    color: currentColor,
    position: monacoNs.editor.MinimapPosition.Inline,
  };
  const incomingMinimap: MonacoType.editor.IModelDecorationMinimapOptions = {
    color: incomingColor,
    position: monacoNs.editor.MinimapPosition.Inline,
  };

  const newDecorations: MonacoType.editor.IModelDeltaDecoration[] = blocks.flatMap((block) => {
    const decorations: MonacoType.editor.IModelDeltaDecoration[] = [
      {
        range: new monacoNs.Range(block.startLine, 1, block.startLine, 1),
        options: {
          isWholeLine: true,
          className: "iris-merge-conflict-current-marker",
          overviewRuler: currentOverviewRuler,
          minimap: currentMinimap,
        },
      },
    ];
    if (block.currentLines.length > 0) {
      decorations.push({
        range: new monacoNs.Range(
          block.startLine + 1,
          1,
          (block.baseLine ?? block.separatorLine) - 1,
          1,
        ),
        options: {
          isWholeLine: true,
          className: "iris-merge-conflict-current",
          overviewRuler: currentOverviewRuler,
          minimap: currentMinimap,
        },
      });
    }
    decorations.push(
      {
        range: new monacoNs.Range(block.separatorLine, 1, block.separatorLine, 1),
        options: {
          isWholeLine: true,
          className: "iris-merge-conflict-incoming-marker",
          overviewRuler: incomingOverviewRuler,
          minimap: incomingMinimap,
        },
      },
      {
        range: new monacoNs.Range(block.endLine, 1, block.endLine, 1),
        options: {
          isWholeLine: true,
          className: "iris-merge-conflict-incoming-marker",
          overviewRuler: incomingOverviewRuler,
          minimap: incomingMinimap,
        },
      },
    );
    if (block.incomingLines.length > 0) {
      decorations.push({
        range: new monacoNs.Range(block.separatorLine + 1, 1, block.endLine - 1, 1),
        options: {
          isWholeLine: true,
          className: "iris-merge-conflict-incoming",
          overviewRuler: incomingOverviewRuler,
          minimap: incomingMinimap,
        },
      });
    }
    return decorations;
  });

  const nextIds = model.deltaDecorations(previousIds, newDecorations);
  modelDecorationIds.set(modelUri, nextIds);
};

const clearConflictDecorations = (monacoNs: Monaco, model: MonacoType.editor.ITextModel) => {
  const modelUri = model.uri.toString();
  const modelDecorationIds = getDecorationIdsForNamespace(monacoNs);
  const previousIds = modelDecorationIds.get(modelUri);
  if (previousIds && previousIds.length > 0) {
    model.deltaDecorations(previousIds, []);
  }
  modelDecorationIds.delete(modelUri);
};

// Commands are registered per Monaco namespace: each namespace has its own
// command registry, and the handlers close over `monacoNs`, so a single
// process-wide flag would (a) skip registration entirely for a second
// namespace whose CodeLens buttons then reference nonexistent commands, and
// (b) leave any retained handlers closed over the wrong namespace.
const registeredCommandDisposablesByNamespace = new WeakMap<
  Monaco,
  MonacoType.IDisposable[]
>();

const ensureCommandsRegistered = (monacoNs: Monaco) => {
  if (registeredCommandDisposablesByNamespace.has(monacoNs)) {
    return;
  }
  registeredCommandDisposablesByNamespace.set(monacoNs, []);

  const createCommandHandler =
    (resolution: MergeConflictResolution) =>
    (_accessor: unknown, args: ConflictCommandArgs): void => {
      resolveConflictInEditor(monacoNs, args, resolution);
    };

  registeredCommandDisposablesByNamespace.get(monacoNs)!.push(
    monacoNs.editor.registerCommand(
      ACCEPT_CURRENT_COMMAND_ID,
      createCommandHandler("current"),
    ),
    monacoNs.editor.registerCommand(
      ACCEPT_INCOMING_COMMAND_ID,
      createCommandHandler("incoming"),
    ),
    monacoNs.editor.registerCommand(
      ACCEPT_BOTH_COMMAND_ID,
      createCommandHandler("both"),
    ),
  );
};

/**
 * Registers the merge-conflict CodeLens provider against every language
 * (`*` selector). CodeLens providers are Monaco-global (not scoped to a
 * single editor instance), so this registration is a reference-counted
 * singleton per Monaco namespace: multiple CodeEditor mounts sharing the
 * same namespace (e.g. split view renders two instances) share one
 * underlying provider/listener set, and it's only torn down once every
 * caller has disposed its handle. Keyed by namespace (rather than a single
 * process-wide variable) so that registering a second, concurrent Monaco
 * namespace doesn't dispose a first namespace's still-live registration —
 * disposing the stale handles afterward couldn't have restored it.
 */
type SharedRegistration = {
  refCount: number;
  dispose: () => void;
  notifyThemeChanged: () => void;
};

const sharedRegistrationsByNamespace = new WeakMap<Monaco, SharedRegistration>();

const createSharedRegistration = (
  monacoNs: Monaco,
): { dispose: () => void; notifyThemeChanged: () => void } => {
  ensureCommandsRegistered(monacoNs);

  const changeEmitter = new monacoNs.Emitter<void>();
  const pendingDecorationUpdates = new Map<
    string,
    { model: MonacoType.editor.ITextModel; blocks: ReturnType<typeof parseMergeConflicts> }
  >();
  const scheduledDecorationUpdates = new Set<string>();
  let disposed = false;

  const scheduleConflictDecorations = (
    model: MonacoType.editor.ITextModel,
    blocks: ReturnType<typeof parseMergeConflicts>,
  ) => {
    const modelUri = model.uri.toString();
    pendingDecorationUpdates.set(modelUri, { model, blocks });
    if (scheduledDecorationUpdates.has(modelUri)) {
      return;
    }

    scheduledDecorationUpdates.add(modelUri);
    queueMicrotask(() => {
      scheduledDecorationUpdates.delete(modelUri);
      const update = pendingDecorationUpdates.get(modelUri);
      pendingDecorationUpdates.delete(modelUri);
      if (disposed || !update || update.model.isDisposed()) {
        return;
      }

      if (update.blocks.length === 0) {
        clearConflictDecorations(monacoNs, update.model);
      } else {
        refreshConflictDecorations(monacoNs, update.model, update.blocks);
      }
    });
  };

  const provider: MonacoType.languages.CodeLensProvider = {
    onDidChange: changeEmitter.event,
    provideCodeLenses: (model) => {
      const blocks = parseMergeConflicts(model.getValue());

      // CodeLens providers can run while Monaco is dispatching a model content
      // change. Mutating decorations here re-enters deltaDecorations before
      // that dispatch has unwound, so coalesce the visual update in a microtask.
      scheduleConflictDecorations(model, blocks);
      if (blocks.length === 0) return { lenses: [], dispose: () => {} };

      const modelUri = model.uri.toString();
      const lenses: MonacoType.languages.CodeLens[] = blocks.flatMap((block) => {
        const args: ConflictCommandArgs = {
          modelUri,
          startLine: block.startLine,
          endLine: block.endLine,
        };
        const range = new monacoNs.Range(block.startLine, 1, block.startLine, 1);

        return [
          {
            range,
            command: {
              id: ACCEPT_CURRENT_COMMAND_ID,
              title: "Accept Current Change",
              arguments: [args],
            },
          },
          {
            range,
            command: {
              id: ACCEPT_INCOMING_COMMAND_ID,
              title: "Accept Incoming Change",
              arguments: [args],
            },
          },
          {
            range,
            command: {
              id: ACCEPT_BOTH_COMMAND_ID,
              title: "Accept Both Changes",
              arguments: [args],
            },
          },
        ];
      });

      return { lenses, dispose: () => {} };
    },
  };

  const providerDisposable = monacoNs.languages.registerCodeLensProvider(
    { language: "*" },
    provider,
  );

  // Fire onDidChange whenever any model's content changes so decorations/
  // lenses stay in sync while typing, not just on initial mount.
  const contentListenerDisposables = new Map<string, MonacoType.IDisposable>();
  const attachContentListener = (model: MonacoType.editor.ITextModel) => {
    const key = model.uri.toString();
    if (contentListenerDisposables.has(key)) {
      return;
    }
    contentListenerDisposables.set(
      key,
      model.onDidChangeContent(() => changeEmitter.fire()),
    );
  };

  monacoNs.editor.getModels().forEach(attachContentListener);
  const createModelDisposable = monacoNs.editor.onDidCreateModel(attachContentListener);
  const disposeModelDisposable = monacoNs.editor.onWillDisposeModel(
    (model: MonacoType.editor.ITextModel) => {
      const key = model.uri.toString();
      contentListenerDisposables.get(key)?.dispose();
      contentListenerDisposables.delete(key);
      clearConflictDecorations(monacoNs, model);
    },
  );

  return {
    dispose: () => {
      disposed = true;
      providerDisposable.dispose();
      changeEmitter.dispose();
      createModelDisposable.dispose();
      disposeModelDisposable.dispose();
      contentListenerDisposables.forEach((d) => d.dispose());
      contentListenerDisposables.clear();

      // Models survive across CodeEditor unmounts, but the provider/listeners
      // that would normally clear stale decorations on model disposal are
      // gone once the last registration is torn down. Clear any decorations
      // this instance left behind so re-opening the (still-live) model
      // doesn't show stale highlights, and so this namespace's decoration
      // map doesn't leak entries for models that never get disposed. Only
      // this namespace's own map is iterated/mutated here, so a concurrent
      // namespace's decoration ids for a model of the same URI are
      // untouched.
      const modelDecorationIds = getDecorationIdsForNamespace(monacoNs);
      modelDecorationIds.forEach((_ids, modelUri) => {
        const model = monacoNs.editor.getModel(monacoNs.Uri.parse(modelUri));
        if (model) {
          clearConflictDecorations(monacoNs, model);
        } else {
          modelDecorationIds.delete(modelUri);
        }
      });
    },
    // Overview ruler/minimap colors are resolved from CSS at decoration-build
    // time (see readCssColorVar above), so an app theme change alone doesn't
    // repaint them — only a subsequent content edit does, since that's the
    // only thing that fires `onDidChange`. Let callers (CodeEditor's theme
    // effect) force a refresh so switching themes updates the marks
    // immediately instead of waiting for the next keystroke.
    notifyThemeChanged: () => changeEmitter.fire(),
  };
};

/**
 * Acquires a reference to the shared merge-conflict CodeLens provider,
 * creating it on first use. Returns a disposable handle — callers (e.g.
 * each mounted CodeEditor instance) must dispose their own handle on
 * unmount. The underlying provider is only torn down once the last handle
 * has been disposed, so split-view panes sharing the same Monaco instance
 * don't fight over registration/teardown.
 */
export const registerMergeConflictCodeLensProvider = (monacoNs: Monaco): MonacoType.IDisposable => {
  let registration = sharedRegistrationsByNamespace.get(monacoNs);
  if (!registration) {
    const { dispose, notifyThemeChanged } = createSharedRegistration(monacoNs);
    registration = { refCount: 0, dispose, notifyThemeChanged };
    sharedRegistrationsByNamespace.set(monacoNs, registration);
  }

  registration.refCount += 1;
  let released = false;

  return {
    dispose: () => {
      if (released) {
        return;
      }
      released = true;

      const current = sharedRegistrationsByNamespace.get(monacoNs);
      if (!current) {
        return;
      }

      current.refCount -= 1;
      if (current.refCount <= 0) {
        current.dispose();
        sharedRegistrationsByNamespace.delete(monacoNs);
      }
    },
  };
};

/**
 * Forces the merge-conflict CodeLens provider to re-fire `onDidChange` so
 * Monaco recomputes lenses/decorations immediately. Overview-ruler/minimap
 * colors are only re-resolved from CSS when this happens (see
 * `refreshConflictDecorations`), so call this after an app/editor theme
 * change — otherwise the marks stay in the old theme's colors until the
 * next content edit. No-op if no provider is currently registered for
 * `monacoNs`.
 */
export const notifyMergeConflictThemeChanged = (monacoNs: Monaco): void => {
  sharedRegistrationsByNamespace.get(monacoNs)?.notifyThemeChanged();
};

/** Test/hot-reload helper — not used in production paths. */
export const __resetMergeConflictCommandsForTests = (monacoNs?: Monaco) => {
  if (monacoNs) {
    registeredCommandDisposablesByNamespace
      .get(monacoNs)
      ?.forEach((d) => d.dispose());
    registeredCommandDisposablesByNamespace.delete(monacoNs);

    sharedRegistrationsByNamespace.get(monacoNs)?.dispose();
    sharedRegistrationsByNamespace.delete(monacoNs);
  }
};
