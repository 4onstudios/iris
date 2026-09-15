/**
 * @jest-environment jsdom
 */

import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../src/styles/TabBar.css", () => ({}), { virtual: true });
jest.mock("../src/components/icons", () => ({
  Exit: () => <span data-testid="exit-icon" />,
}));

import TabBar from "../src/components/TabBar";

type Tab = {
  path: string;
  name: string;
  isPreview?: boolean;
  isDiff?: boolean;
};

const findTabByName = (container: HTMLDivElement, name: string): HTMLElement => {
  const tab = Array.from(container.querySelectorAll(".tab")).find((node) =>
    node.textContent?.includes(name),
  );

  if (!tab) {
    throw new Error(`Tab not found: ${name}`);
  }

  return tab as HTMLElement;
};

const openContextMenuForTab = async (
  container: HTMLDivElement,
  tabName: string,
  clientX = 50,
  clientY = 50,
) => {
  const tab = findTabByName(container, tabName);

  await act(async () => {
    tab.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
      }),
    );
  });
};

const getMenuButton = (label: string): HTMLButtonElement => {
  const button = Array.from(
    document.querySelectorAll<HTMLButtonElement>(".tab-context-menu-item"),
  ).find((node) => node.textContent?.trim() === label);

  if (!button) {
    throw new Error(`Menu button not found: ${label}`);
  }

  return button;
};

describe("TabBar context menu", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    jest.clearAllMocks();
  });

  const renderTabBar = async (openTabs: Tab[], callbacks?: Partial<Record<string, jest.Mock>>) => {
    const onTabClick = callbacks?.onTabClick ?? jest.fn();
    const onTabClose = callbacks?.onTabClose ?? jest.fn();
    const onOpenAsPreview = callbacks?.onOpenAsPreview ?? jest.fn();
    const onCloseOtherTabs = callbacks?.onCloseOtherTabs ?? jest.fn();
    const onCloseTabsToRight = callbacks?.onCloseTabsToRight ?? jest.fn();
    const onAddFileToChat = callbacks?.onAddFileToChat ?? jest.fn();

    await act(async () => {
      root.render(
        <TabBar
          openTabs={openTabs}
          activeTab={openTabs[0]?.path ?? null}
          onTabClick={onTabClick}
          onTabClose={onTabClose}
          onOpenAsPreview={onOpenAsPreview}
          onCloseOtherTabs={onCloseOtherTabs}
          onCloseTabsToRight={onCloseTabsToRight}
          onAddFileToChat={onAddFileToChat}
        />,
      );
    });

    return {
      onTabClick,
      onTabClose,
      onOpenAsPreview,
      onCloseOtherTabs,
      onCloseTabsToRight,
      onAddFileToChat,
    };
  };

  it("scrolls a restored active tab after it is added to the tab list", async () => {
    const scrollIntoView = jest.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });

    try {
      await act(async () => {
        root.render(
          <TabBar
            openTabs={[]}
            activeTab="restored.ts"
            onTabClick={jest.fn()}
            onTabClose={jest.fn()}
          />,
        );
      });
      expect(scrollIntoView).not.toHaveBeenCalled();

      await act(async () => {
        root.render(
          <TabBar
            openTabs={[{ path: "restored.ts", name: "restored.ts" }]}
            activeTab="restored.ts"
            onTabClick={jest.fn()}
            onTabClose={jest.fn()}
          />,
        );
      });

      expect(scrollIntoView).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    }
  });

  it("opens on right-click and closes on outside click or Escape", async () => {
    await renderTabBar([
      { path: "README.md", name: "README.md" },
      { path: "notes.ts", name: "notes.ts" },
    ]);

    await openContextMenuForTab(container, "README.md");
    expect(document.querySelector(".tab-context-menu")).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(document.querySelector(".tab-context-menu")).toBeNull();

    await openContextMenuForTab(container, "README.md");
    expect(document.querySelector(".tab-context-menu")).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector(".tab-context-menu")).toBeNull();
  }, 15000);

  it("invokes context actions with the selected tab path", async () => {
    const callbacks = {
      onOpenAsPreview: jest.fn(),
      onAddFileToChat: jest.fn(),
      onCloseOtherTabs: jest.fn(),
      onCloseTabsToRight: jest.fn(),
      onTabClose: jest.fn(),
    };

    await renderTabBar(
      [
        { path: "README.md", name: "README.md" },
        { path: "notes.ts", name: "notes.ts" },
        { path: "todo.md", name: "todo.md" },
      ],
      callbacks,
    );

    await openContextMenuForTab(container, "README.md");
    await act(async () => {
      getMenuButton("Open Markdown Preview").click();
    });
    expect(callbacks.onOpenAsPreview).toHaveBeenCalledWith("README.md");

    await openContextMenuForTab(container, "README.md");
    await act(async () => {
      getMenuButton("Add File to Chat").click();
    });
    expect(callbacks.onAddFileToChat).toHaveBeenCalledWith("README.md");

    await openContextMenuForTab(container, "README.md");
    await act(async () => {
      getMenuButton("Close Other Tabs").click();
    });
    expect(callbacks.onCloseOtherTabs).toHaveBeenCalledWith("README.md");

    await openContextMenuForTab(container, "README.md");
    await act(async () => {
      getMenuButton("Close Tabs to the Right").click();
    });
    expect(callbacks.onCloseTabsToRight).toHaveBeenCalledWith("README.md");

    await openContextMenuForTab(container, "README.md");
    await act(async () => {
      getMenuButton("Close Tab").click();
    });
    expect(callbacks.onTabClose).toHaveBeenCalledWith("README.md");
  });

  it("shows preview action for SVG tabs", async () => {
    await renderTabBar([
      { path: "logo.svg", name: "logo.svg" },
      { path: "notes.ts", name: "notes.ts" },
    ]);

    await openContextMenuForTab(container, "logo.svg");

    const menuTexts = Array.from(document.querySelectorAll(".tab-context-menu-item"))
      .map((node) => node.textContent?.trim());

    expect(menuTexts).toContain("Open SVG Preview");
  });

  it("disables close actions when there are no eligible tabs", async () => {
    await renderTabBar([{ path: "README.md", name: "README.md" }]);

    await openContextMenuForTab(container, "README.md");

    const closeOthers = getMenuButton("Close Other Tabs");
    const closeRight = getMenuButton("Close Tabs to the Right");

    expect(closeOthers.disabled).toBe(true);
    expect(closeRight.disabled).toBe(true);
  });

  it("hides preview and chat actions for diff tabs", async () => {
    await renderTabBar([
      { path: "diff://README.md", name: "README.md", isDiff: true },
      { path: "notes.ts", name: "notes.ts" },
    ]);

    await openContextMenuForTab(container, "README.md");

    const menuTexts = Array.from(document.querySelectorAll(".tab-context-menu-item"))
      .map((node) => node.textContent?.trim());

    expect(menuTexts).not.toContain("Open Markdown Preview");
    expect(menuTexts).not.toContain("Open SVG Preview");
    expect(menuTexts).not.toContain("Add File to Chat");
  });
});
