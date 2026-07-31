/**
 * @jest-environment jsdom
 */

import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

// ── CSS mocks ──────────────────────────────────────────────────────────────
jest.mock("../src/styles/Header.css", () => ({}), { virtual: true });

// ── Dependency mocks ───────────────────────────────────────────────────────

const mockIsTauri = jest.fn(() => false);
jest.mock("../src/library/tauri", () => ({
  isTauri: (...args: []) => mockIsTauri(...args),
}));

const mockTauriImport = jest.fn();
jest.mock("../src/library/tauriImport", () => ({
  tauriImport: (...args: []) => mockTauriImport(...args),
}));

jest.mock("react-router-dom", () => ({
  Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
}));

jest.mock("../src/auth/useAuth", () => ({
  __esModule: true,
  default: () => ({
    isAuthenticated: false,
    loginWithRedirect: jest.fn(),
    logout: jest.fn(),
  }),
}));

const mockEventBusSubscribe = jest.fn(() => jest.fn());
const mockEventBusEmit = jest.fn();
jest.mock("../src/library/eventBus", () => ({
  eventBus: {
    subscribe: (...args: []) => mockEventBusSubscribe(...args),
    emit: (...args: []) => mockEventBusEmit(...args),
  },
  Events: {
    FOCUS_FILE_QUICK_OPEN: "FOCUS_FILE_QUICK_OPEN",
    OPEN_FILE_BY_PATH: "OPEN_FILE_BY_PATH",
    NAVIGATION_STATE: "NAVIGATION_STATE",
    NAVIGATE_BACK: "NAVIGATE_BACK",
    NAVIGATE_FORWARD: "NAVIGATE_FORWARD",
  },
}));

jest.mock("../src/components/Button", () => ({
  __esModule: true,
  default: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
}));

jest.mock("../src/components/ThemeToggle", () => ({
  __esModule: true,
  default: () => <div data-testid="theme-toggle" />,
}));

jest.mock("../src/components/icons", () => ({
  __esModule: true,
  AiAgent: () => <svg data-testid="icon-aiagent" />,
  Gear: () => <svg data-testid="icon-gear" />,
  Menu: () => <svg data-testid="icon-menu" />,
  Terminal: () => <svg data-testid="icon-terminal" />,
  Search: () => <svg data-testid="icon-search" />,
  Logout: () => <svg data-testid="icon-logout" />,
  LayoutMenu: () => <svg data-testid="icon-layout-menu" />,
  LayoutPrimarySidebar: () => <svg data-testid="icon-layout-primary" />,
  LayoutPanel: () => <svg data-testid="icon-layout-panel" />,
  LayoutSecondarySidebar: () => <svg data-testid="icon-layout-secondary" />,
  LayoutArrangementDefault: () => <svg data-testid="icon-layout-arr-default" />,
  LayoutArrangementSwapped: () => <svg data-testid="icon-layout-arr-swapped" />,
  LayoutArrangementEditorLeft: () => <svg data-testid="icon-layout-arr-editor-left" />,
  LayoutArrangementStackedLeft: () => <svg data-testid="icon-layout-arr-stacked-left" />,
}));

jest.mock("../src/library/iconSizes", () => ({
  ICON_SIZE: { compact: 14, section: 16 },
}));

// ── Helpers ────────────────────────────────────────────────────────────────

import Header from "../src/containers/Header";
import { eventBus, Events } from "../src/library/eventBus";

type Container = Element;

function makeContainer(): Container {
  const div = document.createElement("div");
  document.body.appendChild(div);
  return div as Container;
}

function unmount(container: Container) {
  act(() => { ReactDOM.unmountComponentAtNode(container); });
  container.remove();
}

function render(container: Container, props: Record<string, unknown> = {}) {
  act(() => {
    ReactDOM.render(<Header {...(props as any)} />, container);
  });
}

function getSearchInput(container: Container): HTMLInputElement {
  return container.querySelector(".header-search-input") as HTMLInputElement;
}

function getDropdown(): HTMLElement | null {
  return document.body.querySelector(".header-search-results");
}

function focusInput(input: HTMLInputElement) {
  act(() => { input.focus(); input.dispatchEvent(new Event("focus", { bubbles: true })); });
}

function typeInInput(input: HTMLInputElement, value: string) {
  act(() => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    // Simulate React synthetic onChange
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )?.set;
    nativeInputValueSetter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

// Simulate React onChange the test-friendly way
function simulateChange(input: HTMLInputElement, value: string) {
  act(() => {
    Object.defineProperty(input, "value", { writable: true, value });
    input.dispatchEvent(
      Object.assign(new Event("change", { bubbles: true }), {}),
    );
    // fire synthetic react event by directly invoking the handler bound to the element
    const reactProps = (input as any)["__reactFiber$" + (Object.keys(input).find((k) => k.startsWith("__reactFiber"))?.slice("__reactFiber".length) ?? "")];
    void reactProps; // unused — use fireReactChange instead
  });
}

// The simplest way to trigger React state updates in jsdom tests is to use
// the actual React event system via dispatchEvent on a nativeEvent + React synthetic wrapper.
// For controlled inputs we simulate as if the user typed by reassigning .value and firing
// a React-compatible input event.
function fireChange(input: HTMLInputElement, value: string) {
  act(() => {
    // React reads e.target.value from the native input event
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )!.set!;
    nativeInputValueSetter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("Header – search input (web mode)", () => {
  let container: Container;

  beforeEach(() => {
    mockIsTauri.mockReturnValue(false);
    (window as any).workspaceStructure = null;
    (window as any).tauriWorkspaceStructure = null;
    (window as any).workspaceRoot = undefined;
    mockEventBusSubscribe.mockReturnValue(jest.fn());
    container = makeContainer();
  });

  afterEach(() => {
    unmount(container);
    // Remove any portalled dropdowns left in body
    document.body.querySelectorAll(".header-search-results").forEach((el) => el.remove());
  });

  test("renders search input", () => {
    render(container);
    const input = getSearchInput(container);
    expect(input).not.toBeNull();
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(input.getAttribute("autocorrect")).toBe("off");
    expect(input.getAttribute("autocapitalize")).toBe("none");
  });

  test("dropdown is not visible on initial render", () => {
    render(container);
    expect(getDropdown()).toBeNull();
  });

  test("dropdown appears on input focus when workspace has files", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [
        { type: "file", name: "App.tsx", path: "/iris/App.tsx" },
        { type: "file", name: "Header.tsx", path: "/iris/Header.tsx" },
      ],
    };

    render(container);
    const input = getSearchInput(container);
    focusInput(input);

    const dropdown = getDropdown();
    expect(dropdown).not.toBeNull();
  });

  test("shows 'No matching files' when workspace is empty", () => {
    (window as any).workspaceStructure = { type: "folder", name: "empty", path: "/empty", children: [] };
    render(container);
    focusInput(getSearchInput(container));

    const dropdown = getDropdown();
    expect(dropdown?.textContent).toContain("No matching files");
  });

  test("shows up to 12 files when query is blank", () => {
    const children = Array.from({ length: 20 }, (_, i) => ({
      type: "file",
      name: `file${i}.ts`,
      path: `/iris/file${i}.ts`,
    }));
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children,
    };

    render(container);
    focusInput(getSearchInput(container));

    const items = document.body.querySelectorAll(".header-search-result");
    expect(items.length).toBe(12);
  });

  test("filters results by filename when query is typed", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [
        { type: "file", name: "Header.tsx", path: "/iris/Header.tsx" },
        { type: "file", name: "Footer.tsx", path: "/iris/Footer.tsx" },
        { type: "file", name: "Header.css", path: "/iris/Header.css" },
      ],
    };

    render(container);
    const input = getSearchInput(container);
    focusInput(input);
    fireChange(input, "head");

    const items = document.body.querySelectorAll(".header-search-result");
    const names = Array.from(items).map((el) =>
      el.querySelector(".header-search-result-name")?.textContent,
    );
    expect(names.every((n) => n?.toLowerCase().includes("head"))).toBe(true);
    expect(names).not.toContain("Footer.tsx");
  });

  test("result rows show filename and path", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [{ type: "file", name: "App.tsx", path: "/iris/src/App.tsx" }],
    };

    render(container);
    focusInput(getSearchInput(container));

    const row = document.body.querySelector(".header-search-result");
    expect(row?.querySelector(".header-search-result-name")?.textContent).toBe("App.tsx");
    expect(row?.querySelector(".header-search-result-path")?.textContent).toBeTruthy();
  });

  test("limits filtered results to 20", () => {
    const children = Array.from({ length: 30 }, (_, i) => ({
      type: "file",
      name: `header${i}.ts`,
      path: `/iris/header${i}.ts`,
    }));
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children,
    };

    render(container);
    const input = getSearchInput(container);
    focusInput(input);
    fireChange(input, "header");

    const items = document.body.querySelectorAll(".header-search-result");
    expect(items.length).toBeLessThanOrEqual(20);
  });

  test("pressing Escape hides the dropdown", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [{ type: "file", name: "App.tsx", path: "/iris/App.tsx" }],
    };

    render(container);
    const input = getSearchInput(container);
    focusInput(input);
    expect(getDropdown()).not.toBeNull();

    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    expect(getDropdown()).toBeNull();
  });

  test("clicking outside hides the dropdown", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [{ type: "file", name: "App.tsx", path: "/iris/App.tsx" }],
    };

    render(container);
    focusInput(getSearchInput(container));
    expect(getDropdown()).not.toBeNull();

    act(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    expect(getDropdown()).toBeNull();
  });

  test("pressing Enter on a result emits OPEN_FILE_BY_PATH and closes dropdown", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [{ type: "file", name: "App.tsx", path: "/iris/App.tsx" }],
    };

    render(container);
    const input = getSearchInput(container);
    focusInput(input);

    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });

    expect(mockEventBusEmit).toHaveBeenCalledWith(
      Events.OPEN_FILE_BY_PATH,
      expect.objectContaining({ path: expect.any(String) }),
    );
    expect(getDropdown()).toBeNull();
  });

  test("ArrowDown moves highlight to next result", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [
        { type: "file", name: "A.tsx", path: "/iris/A.tsx" },
        { type: "file", name: "B.tsx", path: "/iris/B.tsx" },
      ],
    };

    render(container);
    const input = getSearchInput(container);
    focusInput(input);

    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
    });

    const active = document.body.querySelector(".header-search-result.active");
    expect(active).not.toBeNull();
    const allItems = document.body.querySelectorAll(".header-search-result");
    expect(active).toBe(allItems[1]);
  });

  test("ArrowUp does not go below index 0", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [
        { type: "file", name: "A.tsx", path: "/iris/A.tsx" },
        { type: "file", name: "B.tsx", path: "/iris/B.tsx" },
      ],
    };

    render(container);
    const input = getSearchInput(container);
    focusInput(input);

    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
      );
    });

    const allItems = document.body.querySelectorAll(".header-search-result");
    expect(allItems[0].classList.contains("active")).toBe(true);
  });

  test("clicking a result emits OPEN_FILE_BY_PATH with correct path", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [{ type: "file", name: "App.tsx", path: "/iris/App.tsx" }],
    };

    render(container);
    focusInput(getSearchInput(container));

    const item = document.body.querySelector(".header-search-result") as HTMLElement;
    act(() => {
      item.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });

    expect(mockEventBusEmit).toHaveBeenCalledWith(
      Events.OPEN_FILE_BY_PATH,
      { path: "/iris/App.tsx" },
    );
  });

  test("workspaceChanged window event refreshes file list", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [{ type: "file", name: "Old.tsx", path: "/iris/Old.tsx" }],
    };

    render(container);
    focusInput(getSearchInput(container));

    let items = document.body.querySelectorAll(".header-search-result");
    expect(items.length).toBe(1);

    // Simulate workspace reload with a new file added
    act(() => {
      (window as any).workspaceStructure = {
        type: "folder",
        name: "iris",
        path: "/iris",
        children: [
          { type: "file", name: "Old.tsx", path: "/iris/Old.tsx" },
          { type: "file", name: "New.tsx", path: "/iris/New.tsx" },
        ],
      };
      window.dispatchEvent(
        new CustomEvent("workspaceChanged", { detail: { path: "/iris" } }),
      );
    });

    items = document.body.querySelectorAll(".header-search-result");
    expect(items.length).toBe(2);
  });

  test("walks nested children to collect files from all depths", () => {
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/iris",
      children: [
        {
          type: "folder",
          name: "src",
          path: "/iris/src",
          children: [
            {
              type: "folder",
              name: "components",
              path: "/iris/src/components",
              children: [
                { type: "file", name: "Button.tsx", path: "/iris/src/components/Button.tsx" },
              ],
            },
          ],
        },
        { type: "file", name: "README.md", path: "/iris/README.md" },
      ],
    };

    render(container);
    focusInput(getSearchInput(container));

    const names = Array.from(
      document.body.querySelectorAll(".header-search-result-name"),
    ).map((el) => el.textContent);

    expect(names).toContain("Button.tsx");
    expect(names).toContain("README.md");
  });
});

describe("Header – search input (Tauri desktop mode)", () => {
  let container: Container;
  const mockInvoke = jest.fn();

  beforeEach(() => {
    mockIsTauri.mockReturnValue(true);
    (window as any).workspaceRoot = "/Users/test/iris";
    (window as any).workspaceStructure = null;
    (window as any).tauriWorkspaceStructure = null;
    mockEventBusSubscribe.mockReturnValue(jest.fn());

    mockInvoke.mockResolvedValue({
      files: [
        { name: "App.tsx", path: "/Users/test/iris/src/App.tsx", relativePath: "src/App.tsx" },
        { name: "Header.tsx", path: "/Users/test/iris/src/containers/Header.tsx", relativePath: "src/containers/Header.tsx" },
        { name: "theme.css", path: "/Users/test/iris/src/styles/theme.css", relativePath: "src/styles/theme.css" },
      ],
    });

    mockTauriImport.mockResolvedValue({ invoke: mockInvoke });

    container = makeContainer();
  });

  afterEach(() => {
    unmount(container);
    document.body.querySelectorAll(".header-search-results").forEach((el) => el.remove());
    jest.clearAllMocks();
  });

  test("calls list_workspace_files with the workspace root on focus", async () => {
    render(container);
    const input = getSearchInput(container);

    await act(async () => {
      input.focus();
      input.dispatchEvent(new Event("focus", { bubbles: true }));
      await Promise.resolve(); // flush microtasks
      await Promise.resolve();
    });

    expect(mockInvoke).toHaveBeenCalledWith("list_workspace_files", {
      cwd: "/Users/test/iris",
    });
  });

  test("focus event does not select the header search text", async () => {
    render(container);
    const input = getSearchInput(container);

    fireChange(input, "Header.tsx");

    const rafSpy = jest
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback) => {
        callback(0);
        return 0;
      });

    const subscribeCalls = mockEventBusSubscribe.mock.calls as unknown as Array<
      [string, () => void]
    >;
    const focusHandler = subscribeCalls.find(
      ([event]) => event === Events.FOCUS_FILE_QUICK_OPEN,
    )?.[1];

    expect(focusHandler).toBeDefined();

    await act(async () => {
      focusHandler?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    rafSpy.mockRestore();

    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(input.selectionEnd);
  });

  test("double clicking the desktop search input leaves the caret collapsed", async () => {
    render(container);
    const input = getSearchInput(container);

    fireChange(input, "Header.tsx");

    await act(async () => {
      input.focus();
      input.setSelectionRange(0, 6);
      input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail: 1 }));
      input.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, detail: 1 }));
      input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, detail: 2 }));
      input.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, detail: 2 }));
      input.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2 }));
    });

    expect(input.selectionStart).toBe(input.selectionEnd);
    expect(input.selectionStart).toBe(input.value.length);
  });

  test("second mousedown on the desktop search input is prevented", async () => {
    render(container);
    const input = getSearchInput(container);

    await act(async () => {
      input.focus();
      input.dispatchEvent(new Event("focus", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const mouseDown = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      detail: 2,
    });

    const prevented = !input.dispatchEvent(mouseDown);

    expect(mouseDown.defaultPrevented || prevented).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  test("desktop search input collapses any selection back to the caret", async () => {
    render(container);
    const input = getSearchInput(container);

    fireChange(input, "Header.tsx");

    await act(async () => {
      input.focus();
      input.setSelectionRange(0, 6);
      input.dispatchEvent(new Event("select", { bubbles: true }));
    });

    expect(input.selectionStart).toBe(input.selectionEnd);
    expect(input.selectionStart).toBe(input.value.length);
  });

  test("typing in the quick open input does not refetch workspace files", async () => {
    render(container);
    const input = getSearchInput(container);

    await act(async () => {
      input.focus();
      input.dispatchEvent(new Event("focus", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    mockInvoke.mockClear();

    fireChange(input, "hea");

    expect(mockInvoke).not.toHaveBeenCalled();
    expect(document.body.querySelectorAll(".header-search-result").length).toBeGreaterThan(0);
  });

  test("populates dropdown with files returned by the Tauri command", async () => {
    render(container);
    const input = getSearchInput(container);

    await act(async () => {
      input.focus();
      input.dispatchEvent(new Event("focus", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const names = Array.from(
      document.body.querySelectorAll(".header-search-result-name"),
    ).map((el) => el.textContent);

    expect(names).toContain("App.tsx");
    expect(names).toContain("Header.tsx");
    expect(names).toContain("theme.css");
  });

  test("shows relative path (parent dir) in the path column", async () => {
    render(container);
    const input = getSearchInput(container);

    await act(async () => {
      input.focus();
      input.dispatchEvent(new Event("focus", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const paths = Array.from(
      document.body.querySelectorAll(".header-search-result-path"),
    ).map((el) => el.textContent);

    // relativePath "src/App.tsx" → parent dir "src"
    expect(paths).toContain("src");
    // relativePath "src/containers/Header.tsx" → parent dir "src/containers"
    expect(paths).toContain("src/containers");
  });

  test("falls back to tree walker when Tauri command rejects", async () => {
    mockInvoke.mockRejectedValue(new Error("command not found"));

    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/Users/test/iris",
      children: [
        { type: "file", name: "Fallback.tsx", path: "/Users/test/iris/Fallback.tsx" },
      ],
    };

    render(container);
    const input = getSearchInput(container);

    await act(async () => {
      input.focus();
      input.dispatchEvent(new Event("focus", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const names = Array.from(
      document.body.querySelectorAll(".header-search-result-name"),
    ).map((el) => el.textContent);

    expect(names).toContain("Fallback.tsx");
  });

  test("uses workspaceStructure.path as fallback when workspaceRoot is missing", async () => {
    (window as any).workspaceRoot = undefined;
    (window as any).workspaceStructure = {
      type: "folder",
      name: "iris",
      path: "/Users/test/iris",
      children: [],
    };

    render(container);
    const input = getSearchInput(container);

    await act(async () => {
      input.focus();
      input.dispatchEvent(new Event("focus", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    // Should still call the Tauri command using workspaceStructure.path
    expect(mockInvoke).toHaveBeenCalledWith("list_workspace_files", {
      cwd: "/Users/test/iris",
    });
  });

  test("dropdown renders via portal into document.body (not inside header)", async () => {
    render(container);
    const input = getSearchInput(container);

    await act(async () => {
      input.focus();
      input.dispatchEvent(new Event("focus", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    // The dropdown must NOT be a descendant of the header element
    const header = container.querySelector(".header");
    const dropdown = document.body.querySelector(".header-search-results");

    expect(dropdown).not.toBeNull();
    expect(header?.contains(dropdown)).toBe(false);
    // But it IS a direct child of body (portal target)
    expect(dropdown?.parentElement).toBe(document.body);
  });
});
