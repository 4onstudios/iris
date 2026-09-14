/**
 * @jest-environment jsdom
 *
 * Regression test for the QuotaExceededError crash: Sidebar persists its
 * expanded/active-tab state to localStorage in a passive effect that runs
 * on every mount (isExpanded/activeTab always have initial values). If
 * localStorage.setItem throws, that error must not propagate out of the
 * effect and tear down the component tree.
 */
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

jest.mock("../src/styles/SideBar.css", () => ({}), { virtual: true });

jest.mock("../src/auth/useAuth", () => ({
  __esModule: true,
  default: () => ({
    isAuthenticated: true,
    loginWithRedirect: jest.fn(),
    logout: jest.fn(),
  }),
}));

jest.mock("../src/components/fileExplorer/Explorer", () => ({
  __esModule: true,
  default: () => <div data-testid="file-explorer" />,
}));

jest.mock("../src/components/SearchPanel", () => ({
  __esModule: true,
  default: () => <div data-testid="search-panel" />,
}));

jest.mock("../src/components/ExtensionsPanel", () => ({
  __esModule: true,
  default: () => <div data-testid="extensions-panel" />,
}));

jest.mock("../src/library/eventBus", () => ({
  eventBus: {
    subscribe: jest.fn(() => jest.fn()),
    publish: jest.fn(),
  },
  Events: {
    OPEN_SEARCH_PANEL: "OPEN_SEARCH_PANEL",
    FILE_SAVE: "FILE_SAVE",
  },
}));

jest.mock("../src/library/diff", () => ({
  openDiffTab: jest.fn(),
}));

jest.mock("../src/library/tauri", () => ({
  isTauri: () => false,
}));

jest.mock("../src/library/tauriImport", () => ({
  tauriImport: jest.fn(),
}));

jest.mock("../src/library/agentApi", () => ({
  resolveApiUrl: (path: string) => path,
}));

jest.mock("../src/api/pollWithBackoff", () => ({
  createBackoffPoller: () => ({
    start: jest.fn(),
    stop: jest.fn(),
    trigger: jest.fn(),
  }),
}));

// No workspace open, so the source-control effect short-circuits without fetching.
jest.mock("../src/library/workspaceIdentity", () => ({
  getWorkspaceRoot: () => "",
}));

jest.mock("../src/library/sourceControlPath", () => ({
  getSourceDisplayPath: (path: string) => path,
}));

import Sidebar from "../src/containers/SideBar";

describe("Sidebar resilience to localStorage quota errors", () => {
  let container: HTMLDivElement;
  let setItemSpy: jest.SpyInstance;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);

    setItemSpy = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.restoreAllMocks();
  });

  it("still mounts and renders when localStorage.setItem throws QuotaExceededError", async () => {
    await act(async () => {
      ReactDOM.render(<Sidebar />, container);
    });

    // The persistence effect ran (and threw internally) but was caught.
    expect(setItemSpy).toHaveBeenCalledWith(
      "sidebarState",
      expect.any(String),
    );
    expect(container.querySelector('[data-testid="file-explorer"]')).not.toBeNull();
  });
});
