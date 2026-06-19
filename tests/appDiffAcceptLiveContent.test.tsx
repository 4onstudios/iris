/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

const mockReact = require("react");

jest.mock("../src/styles/App.css", () => ({}), { virtual: true });
jest.mock("../src/styles/ImagePreview.css", () => ({}), { virtual: true });

const mockGitDiffEditorSpy = jest.fn();
const mockTabBarSpy = jest.fn();

jest.mock("../src/components/GitDiffEditor", () => ({
  __esModule: true,
  default: (props: unknown) => {
    mockGitDiffEditorSpy(props);
    return null;
  },
}));

jest.mock("../src/auth/withAuth", () => ({
  __esModule: true,
  default:
    (Component: React.ComponentType<any>) =>
    (props: Record<string, unknown>) =>
      mockReact.createElement(Component, props),
}));

jest.mock("../src/library/utilities", () => ({
  withRouter:
    (Component: React.ComponentType<any>) =>
    (props: Record<string, unknown>) =>
      mockReact.createElement(Component, props),
  updateDirtyByPathForContent: (prev: Record<string, boolean>) => prev,
}));

jest.mock("../src/containers/Header", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/containers/CodeEditor", () => ({
  __esModule: true,
  default: () => null,
  detectLanguageFromFilename: () => ({ label: "TypeScript", value: "typescript", compilerId: null, mode: null }),
}));
jest.mock("../src/containers/ChatBot", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/components/TabBar", () => ({
  __esModule: true,
  default: (props: unknown) => {
    mockTabBarSpy(props);
    return null;
  },
}));
jest.mock("../src/components/ResizablePanel", () => ({
  __esModule: true,
  default: ({ children }: { children?: React.ReactNode }) => children || null,
}));
jest.mock("../src/contexts/ObservabilityContext", () => ({
  __esModule: true,
  ObservabilityProvider: ({ children }: { children?: React.ReactNode }) => children || null,
}));
jest.mock("../src/contexts/AgentContext", () => ({
  __esModule: true,
  AgentProvider: ({ children }: { children?: React.ReactNode }) => children || null,
}));
jest.mock("../src/contexts/WorkspaceContext", () => ({
  __esModule: true,
  useWorkspace: () => ({ updateCurrentFile: jest.fn() }),
}));

jest.mock("../src/library/observabilityHooks", () => ({
  __esModule: true,
  useFileTracking: () => ({
    trackFileOpen: jest.fn(),
    trackFileClose: jest.fn(),
    trackCodeChange: jest.fn(),
  }),
}));

jest.mock("../src/library/fileSystemDB", () => ({
  __esModule: true,
  saveOpenTabs: jest.fn(),
  loadOpenTabs: () => ({ openTabs: [], activeTab: null }),
  loadAllFileHandles: jest.fn(async () => ({})),
  saveFileHandle: jest.fn(),
  loadDirectoryHandle: jest.fn(async () => null),
  clearOpenTabsState: jest.fn(),
}));

jest.mock("../src/library/fileOperations", () => ({
  __esModule: true,
  saveFileWithFeedback: jest.fn(async () => ({ success: true, path: "" })),
  isFileWritable: jest.fn(async () => true),
  deleteFileViaServer: jest.fn(async () => ({ success: true })),
  writeFileViaServer: jest.fn(async () => ({ success: true })),
}));

jest.mock("../src/library/constants", () => ({
  __esModule: true,
  DEFAULT_LANGUAGE: {
    label: "TypeScript",
    value: "typescript",
    compilerId: null,
    mode: null,
  },
}));

jest.mock("../src/library/diffSession", () => ({
  __esModule: true,
  createDiffSession: jest.fn((filePath: string, originalContent: string, modifiedContent: string, options?: { version?: number }) => ({
    filePath,
    originalContent,
    modifiedContent,
    diffContent: `--- ${filePath}\n+++ ${filePath}`,
    linesAdded: 1,
    linesRemoved: 1,
    hunks: [],
    sessionVersion: options?.version || 1,
  })),
}));

jest.mock("../src/api/chatgpt", () => ({ __esModule: true, codeEditOpenAI: jest.fn() }));
jest.mock("../src/api/anthropic", () => ({ __esModule: true, codeEditClaude: jest.fn() }));
jest.mock("../src/library/tauriImport", () => ({ __esModule: true, tauriImport: jest.fn() }));

const eventSubscribers: Record<string, Set<(data?: unknown) => void>> = {};

jest.mock("../src/library/eventBus", () => ({
  __esModule: true,
  eventBus: {
    subscribe: jest.fn((event: string, callback: (data?: unknown) => void) => {
      if (!event) {
        return () => {};
      }
      if (!eventSubscribers[event]) {
        eventSubscribers[event] = new Set();
      }
      eventSubscribers[event].add(callback);
      return () => eventSubscribers[event]?.delete(callback);
    }),
    emit: jest.fn((event: string, data?: unknown) => {
      if (!event) {
        return;
      }
      eventSubscribers[event]?.forEach((cb) => cb(data));
    }),
  },
  Events: {
    EDITOR_ALERT: "EDITOR_ALERT",
    NAVIGATION_STATE: "NAVIGATION_STATE",
    REQUEST_FILE_CONTENTS: "REQUEST_FILE_CONTENTS",
    FILE_CONTENTS_RESPONSE: "FILE_CONTENTS_RESPONSE",
    FILE_LOADED: "FILE_LOADED",
    CLOSE_DIFF_TAB: "CLOSE_DIFF_TAB",
    CLEAR_ALL_DIFFS: "CLEAR_ALL_DIFFS",
    OPEN_DIFF_TAB: "OPEN_DIFF_TAB",
    TAB_SWITCH: "TAB_SWITCH",
    FILE_SELECT: "FILE_SELECT",
    FOCUS_FILE_QUICK_OPEN: "FOCUS_FILE_QUICK_OPEN",
  },
}));

jest.mock("../src/library/tauri", () => ({ __esModule: true, isTauri: () => false }));

jest.mock("../src/library/fileTypes", () => ({
  __esModule: true,
  isBinaryPreviewFile: () => false,
  isImageFile: () => false,
  resolveFileViewerType: () => "code",
}));

jest.mock("../src/library/useKnowledgeGraph", () => ({
  __esModule: true,
  useKnowledgeGraph: () => ({ parseFile: jest.fn(async () => ({ success: true })) }),
}));

jest.mock("../src/containers/ChatMessage", () => ({
  __esModule: true,
  globalOpenedDiffs: new Set<string>(),
}));

jest.mock("../src/routes/undoPersistence", () => ({
  __esModule: true,
  persistUndoToDisk: jest.fn(async () => ({ success: true, mode: "write" })),
}));

jest.mock("../src/library/appZoom", () => ({
  __esModule: true,
  APP_EDITOR_ZOOM_CONFIG: { step: 1, defaultValue: 14 },
  APP_ZOOM_STORAGE_KEYS: { ui: "app-ui-zoom", editor: "app-editor-zoom" },
  APP_UI_ZOOM_CONFIG: { commandStep: 1, defaultValue: 0 },
  editorZoomLevelToScale: () => 1,
  getStoredEditorZoomLevel: () => 14,
  getStoredUiZoom: () => 0,
  isZoomInShortcut: () => false,
  isZoomOutShortcut: () => false,
  isZoomResetShortcut: () => false,
  stepEditorZoomLevel: (value: number) => value,
  stepUiZoomLevel: (value: number) => value,
  uiZoomLevelToScale: () => 1,
}));

jest.mock("../src/library/iconSizes", () => ({
  __esModule: true,
  ICON_SIZE: { illustration: 48 },
}));

jest.mock("../src/containers/SideBar", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/components/icons", () => ({ __esModule: true, FolderOpen: () => null }));
jest.mock("../src/components/ObservabilityDashboard", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/components/TerminalPanel", () => ({ __esModule: true, default: () => null }));
jest.mock("../src/components/Settings", () => ({ __esModule: true, default: () => null }));

import App from "../src/routes/App";
import { eventBus, Events } from "../src/library/eventBus";

describe("App diff accept flow", () => {
  let container: HTMLDivElement;

  const WORKSPACE_ROOT = "/Users/uka.osim/iris";
  const FILE_PATH = `${WORKSPACE_ROOT}/README.md`;
  const OLD_CONTENT = "line1\nline2\nold-line\nline4\n";
  const NEW_CONTENT = "line1\nline2\nnew-line\nline4\n";
  const PARTIAL_ACCEPTED = "line1\nline2\npartially-kept-line\nline4\n";

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    mockGitDiffEditorSpy.mockClear();
    mockTabBarSpy.mockClear();

    (window as any).workspaceStructure = {
      type: "folder",
      path: WORKSPACE_ROOT,
      children: [{ type: "file", path: FILE_PATH }],
    };
    (window as any).tauriWorkspaceStructure = null;
    (window as any).workspaceRoot = WORKSPACE_ROOT;
    (window as any).directoryHandle = null;
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();

    Object.values(eventSubscribers).forEach((set) => set.clear());

    (window as any).workspaceStructure = null;
    (window as any).tauriWorkspaceStructure = null;
    (window as any).workspaceRoot = undefined;
    (window as any).directoryHandle = undefined;

    jest.clearAllMocks();
  });

  it("accepts live modified diff content after in-editor hunk adjustments", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(App, {
          auth: {
            isAuthenticated: false,
            loginWithRedirect: jest.fn(),
          },
        }),
        container,
      );
    });

    await act(async () => {
      eventBus.emit(Events.OPEN_DIFF_TAB, {
        filePath: FILE_PATH,
        originalContent: OLD_CONTENT,
        modifiedContent: NEW_CONTENT,
        diffContent: "@@ -3 +3 @@",
      });
    });

    let latestProps = mockGitDiffEditorSpy.mock.calls[mockGitDiffEditorSpy.mock.calls.length - 1][0] as Record<string, unknown>;
    expect(latestProps.oldCode).toBe(OLD_CONTENT);
    expect(latestProps.newCode).toBe(NEW_CONTENT);

    await act(async () => {
      (latestProps.onModifiedCodeChange as (value: string) => void)?.(PARTIAL_ACCEPTED);
    });

    await act(async () => {
      eventBus.emit(Events.CLOSE_DIFF_TAB, {
        filePath: FILE_PATH,
        accept: true,
        // Simulate stale payload coming from tool event.
        newContent: NEW_CONTENT,
      });
    });

    await act(async () => {
      eventBus.emit(Events.OPEN_DIFF_TAB, {
        filePath: FILE_PATH,
        modifiedContent: "line1\nline2\nsecond-pass-line\nline4\n",
        diffContent: "@@ -3 +3 @@",
      });
    });

    latestProps = mockGitDiffEditorSpy.mock.calls[mockGitDiffEditorSpy.mock.calls.length - 1][0] as Record<string, unknown>;

    // Baseline (original side) should now reflect the live in-diff edited content,
    // not the stale newContent payload from CLOSE_DIFF_TAB.
    expect(latestProps.oldCode).toBe(PARTIAL_ACCEPTED);
  });

  it("restores source file tab+focus after closing diff when source tab was missing", async () => {
    await act(async () => {
      ReactDOM.render(
        React.createElement(App, {
          auth: {
            isAuthenticated: false,
            loginWithRedirect: jest.fn(),
          },
        }),
        container,
      );
    });

    const filePath = `${WORKSPACE_ROOT}/src/recover.ts`;

    await act(async () => {
      eventBus.emit(Events.OPEN_DIFF_TAB, {
        filePath,
        originalContent: "const a = 1;\n",
        modifiedContent: "const a = 2;\n",
        diffContent: "@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n",
      });
    });

    await act(async () => {
      eventBus.emit(Events.CLOSE_DIFF_TAB, {
        filePath,
        accept: true,
        newContent: "const a = 2;\n",
      });
    });

    await act(async () => {
      eventBus.emit(Events.TAB_SWITCH, filePath);
    });

    const latestTabBarProps =
      mockTabBarSpy.mock.calls[mockTabBarSpy.mock.calls.length - 1][0] as {
        openTabs: Array<{ path: string }>;
        activeTab: string | null;
      };

    expect(latestTabBarProps.activeTab).toBe(filePath);
    expect(latestTabBarProps.openTabs.some((tab) => tab.path === filePath)).toBe(true);
    expect(latestTabBarProps.openTabs.some((tab) => tab.path === `diff://${filePath}`)).toBe(false);
  });

  it("complete deletion+addition flow: multi-hunk diff → partial accept → second pass → reversed (stale open file)", async () => {
    // ─── File evolution ──────────────────────────────────────────────────────
    //
    // ROUND 1 — agent removes 3 lines, adds 3 new lines (mixed deletion+addition)
    //
    // ORIGINAL (8 lines):
    //   import React from 'react';
    //   import { useState } from 'react';
    //                                          ← blank line (DELETED)
    //   const OLD_HELPER = () => {};           ← DELETED
    //                                          ← blank line (DELETED)
    //   export function App() {
    //     return <div>hello</div>;
    //   }
    //
    // AFTER_FIRST_WRITE (7 lines — 3 deletions, 3 additions):
    //   import React from 'react';
    //   import { useState, useEffect } from 'react';  ← ADDED (changed import)
    //   import { logger } from './logger';             ← ADDED (new import)
    //   export function App() {
    //     useEffect(() => { logger.log('mounted'); }, []);  ← ADDED (new body)
    //     return <div>hello</div>;
    //   }
    //
    // PARTIAL_ACCEPT (8 lines — user reverts the blank-line deletion via hunk reject):
    //   import React from 'react';
    //   import { useState, useEffect } from 'react';
    //   import { logger } from './logger';
    //                                          ← user kept this blank line
    //   export function App() {
    //     useEffect(() => { logger.log('mounted'); }, []);
    //     return <div>hello</div>;
    //   }
    //
    // ROUND 2 — agent edits two lines inside App body:
    //   import React from 'react';
    //   import { useState, useEffect } from 'react';
    //   import { logger } from './logger';
    //                                          ← blank line
    //   export function App() {
    //     useEffect(() => { logger.log('v2'); }, []);   ← changed log message
    //     return <div>hello world</div>;               ← changed JSX
    //   }
    // ─────────────────────────────────────────────────────────────────────────

    const ORIGINAL =
      "import React from 'react';\n" +
      "import { useState } from 'react';\n" +
      "\n" +
      "const OLD_HELPER = () => {};\n" +
      "\n" +
      "export function App() {\n" +
      "  return <div>hello</div>;\n" +
      "}\n";

    const AFTER_FIRST_WRITE =
      "import React from 'react';\n" +
      "import { useState, useEffect } from 'react';\n" +
      "import { logger } from './logger';\n" +
      "export function App() {\n" +
      "  useEffect(() => { logger.log('mounted'); }, []);\n" +
      "  return <div>hello</div>;\n" +
      "}\n";

    // User inspects the diff and decides to revert the blank-line deletion hunk
    // by editing in the Monaco DiffEditor — the editor's onModifiedCodeChange fires
    // with this adjusted content.
    const PARTIAL_ACCEPT =
      "import React from 'react';\n" +
      "import { useState, useEffect } from 'react';\n" +
      "import { logger } from './logger';\n" +
      "\n" +
      "export function App() {\n" +
      "  useEffect(() => { logger.log('mounted'); }, []);\n" +
      "  return <div>hello</div>;\n" +
      "}\n";

    const AFTER_SECOND_WRITE =
      "import React from 'react';\n" +
      "import { useState, useEffect } from 'react';\n" +
      "import { logger } from './logger';\n" +
      "\n" +
      "export function App() {\n" +
      "  useEffect(() => { logger.log('v2'); }, []);\n" +
      "  return <div>hello world</div>;\n" +
      "}\n";

    const SRC_FILE = `${WORKSPACE_ROOT}/src/App.tsx`;

    await act(async () => {
      ReactDOM.render(
        React.createElement(App, {
          auth: { isAuthenticated: false, loginWithRedirect: jest.fn() },
        }),
        container,
      );
    });

    // ── Round 1: open diff with 3 deletions + 3 additions ────────────────────
    await act(async () => {
      eventBus.emit(Events.OPEN_DIFF_TAB, {
        filePath: SRC_FILE,
        originalContent: ORIGINAL,
        modifiedContent: AFTER_FIRST_WRITE,
        diffContent:
          "@@ -2,5 +2,3 @@\n" +
          "-import { useState } from 'react';\n" +
          "-\n" +
          "-const OLD_HELPER = () => {};\n" +
          "-\n" +
          "+import { useState, useEffect } from 'react';\n" +
          "+import { logger } from './logger';\n" +
          "@@ -6,2 +5,3 @@\n" +
          "+  useEffect(() => { logger.log('mounted'); }, []);\n",
        linesAdded: 3,
        linesRemoved: 4,
      });
    });

    let props = mockGitDiffEditorSpy.mock.calls[mockGitDiffEditorSpy.mock.calls.length - 1][0] as Record<string, unknown>;

    // Left (original/red) = pre-write, Right (modified/green) = post-write.
    expect(props.oldCode).toBe(ORIGINAL);
    expect(props.newCode).toBe(AFTER_FIRST_WRITE);

    // ── Simulate user reverting the blank-line deletion hunk ─────────────────
    await act(async () => {
      (props.onModifiedCodeChange as (v: string) => void)?.(PARTIAL_ACCEPT);
    });

    // ── Accept diff (stale tool payload carries AFTER_FIRST_WRITE) ───────────
    await act(async () => {
      eventBus.emit(Events.CLOSE_DIFF_TAB, {
        filePath: SRC_FILE,
        accept: true,
        newContent: AFTER_FIRST_WRITE, // stale — user edited it in the diff editor
      });
    });

    const callCountAfterRound1 = mockGitDiffEditorSpy.mock.calls.length;

    // ── Round 2: second agent write on top of the accepted state ─────────────
    await act(async () => {
      eventBus.emit(Events.OPEN_DIFF_TAB, {
        filePath: SRC_FILE,
        originalContent: PARTIAL_ACCEPT,   // agent captured the true pre-write state
        modifiedContent: AFTER_SECOND_WRITE,
        diffContent:
          "@@ -6,2 +6,2 @@\n" +
          "-  useEffect(() => { logger.log('mounted'); }, []);\n" +
          "+  useEffect(() => { logger.log('v2'); }, []);\n" +
          "-  return <div>hello</div>;\n" +
          "+  return <div>hello world</div>;\n",
        linesAdded: 2,
        linesRemoved: 2,
      });
    });

    expect(mockGitDiffEditorSpy.mock.calls.length).toBeGreaterThan(callCountAfterRound1);

    props = mockGitDiffEditorSpy.mock.calls[mockGitDiffEditorSpy.mock.calls.length - 1][0] as Record<string, unknown>;

    // Original side must be the partially-accepted state (not stale AFTER_FIRST_WRITE)
    expect(props.oldCode).toBe(PARTIAL_ACCEPT);
    expect(props.newCode).toBe(AFTER_SECOND_WRITE);

    // oldCode must contain the blank line the user kept (the reverted hunk)
    expect(props.oldCode as string).toContain("\n\n");

    // oldCode must NOT contain the deleted helper that was removed in round 1
    expect(props.oldCode as string).not.toContain("OLD_HELPER");

    // newCode must show both the updated log message and updated JSX
    expect(props.newCode as string).toContain("logger.log('v2')");
    expect(props.newCode as string).toContain("hello world");

    // ── Reversed scenario: file open in focus → defaultContent is stale ──────
    // Simulate the file being open in an editor tab: the ChatBot passes
    // defaultContent = PARTIAL_ACCEPT (the open editor's snapshot) while the
    // agent has already written AFTER_SECOND_WRITE to disk.  The diff must
    // still show PARTIAL_ACCEPT on the left and AFTER_SECOND_WRITE on the right.
    await act(async () => {
      eventBus.emit(Events.OPEN_DIFF_TAB, {
        filePath: SRC_FILE,
        originalContent: PARTIAL_ACCEPT,
        modifiedContent: AFTER_SECOND_WRITE,
        defaultContent: PARTIAL_ACCEPT,   // stale open-file snapshot
        diffContent: "@@ -6,2 +6,2 @@",
        linesAdded: 2,
        linesRemoved: 2,
      });
    });

    props = mockGitDiffEditorSpy.mock.calls[mockGitDiffEditorSpy.mock.calls.length - 1][0] as Record<string, unknown>;

    // Despite the stale defaultContent matching originalContent, the payload
    // sides must win — the diff must not appear as "no change".
    expect(props.oldCode).toBe(PARTIAL_ACCEPT);
    expect(props.newCode).toBe(AFTER_SECOND_WRITE);
    expect(props.oldCode).not.toBe(props.newCode);
  });

  it("expands snippet diff to full file when file tab was never opened", async () => {
    // ─── Scenario ────────────────────────────────────────────────────────────
    // The agent writes a new version of a file that was never opened as a tab
    // in the editor (no entry in fileContentsRef, no defaultContent in the
    // OPEN_DIFF_TAB payload).  The event carries only the changed snippet, but
    // the full post-write file is available on disk (saved file handle).
    //
    // Expected: resolveDiffTabContents expands the snippet into the full file —
    // the same behaviour as when the file IS open in the editor.
    // ─────────────────────────────────────────────────────────────────────────

    const NEVER_OPENED_FILE = `${WORKSPACE_ROOT}/src/helpers.ts`;

    // Full file as it exists on disk after the agent write.
    const FULL_FILE_CONTENT =
      "// helpers\n" +
      "export const add = (a: number, b: number) => a + b;\n" +
      "export const sub = (a: number, b: number) => a - b;\n";

    // The agent's OPEN_DIFF_TAB payload carries only the two changed lines (a
    // snippet) — the first comment line is NOT included.
    const SNIPPET_ORIGINAL = "export const add = (a: number, b: number) => a + b;\n";
    const SNIPPET_MODIFIED =
      "export const add = (a: number, b: number) => a + b;\n" +
      "export const sub = (a: number, b: number) => a - b;\n";

    // Wire the saved-handle path so readOriginalFromPath returns the full file.
    // This simulates a browser-mode project where the file handle was saved to
    // IndexedDB even though the tab was never opened during this session.
    const { loadAllFileHandles } = jest.requireMock("../src/library/fileSystemDB");
    (loadAllFileHandles as jest.Mock).mockImplementationOnce(async () => ({
      [NEVER_OPENED_FILE]: {
        getFile: async () => ({ text: async () => FULL_FILE_CONTENT }),
      },
    }));

    await act(async () => {
      ReactDOM.render(
        React.createElement(App, {
          auth: { isAuthenticated: false, loginWithRedirect: jest.fn() },
        }),
        container,
      );
    });

    // Open diff: snippet payload, no defaultContent, file tab never opened.
    await act(async () => {
      eventBus.emit(Events.OPEN_DIFF_TAB, {
        filePath: NEVER_OPENED_FILE,
        originalContent: SNIPPET_ORIGINAL,
        modifiedContent: SNIPPET_MODIFIED,
        diffContent: "@@ -1 +1,2 @@\n export const add = (a: number, b: number) => a + b;\n+export const sub = (a: number, b: number) => a - b;\n",
      });
    });

    const latestProps = mockGitDiffEditorSpy.mock.calls[mockGitDiffEditorSpy.mock.calls.length - 1][0] as Record<string, unknown>;

    // Right (new) side should be the full file — snippet expanded via disk read.
    expect(latestProps.newCode).toBe(FULL_FILE_CONTENT);

    // The header comment not in the snippet must appear (proves expansion happened).
    expect(latestProps.newCode as string).toContain("// helpers");

    // Left (old) side should show the full original file (comment + original add line).
    expect(latestProps.oldCode as string).toContain("// helpers");
    expect(latestProps.oldCode as string).not.toContain("export const sub");
  });
});
