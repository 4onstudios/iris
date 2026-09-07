/**
 * @jest-environment jsdom
 *
 * Panels are allowed to flex-shrink when their combined requested widths
 * exceed the row (see `.main-content > .resizable-panel` in App.css), so a
 * panel's rendered width can be narrower than the width it has in state.
 *
 * Drag maths and persistence both read that state, so without reconciliation
 * the first drag snaps the panel back to its (wider) requested width and the
 * handle jumps away from the pointer. These tests pin the reconciliation:
 * jsdom does no layout, so rendered widths are simulated by stubbing
 * `getBoundingClientRect`, which is exactly the API the component reads.
 */
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

jest.mock("../src/styles/ResizablePanel.css", () => ({}), { virtual: true });

import ResizablePanel from "../src/components/ResizablePanel";

/**
 * Force `panel` to report `renderedWidth`, standing in for the flex shrinking
 * a real browser would apply. Returns a handle to drop the stub once the
 * component has committed the reconciled width.
 */
const stubRenderedWidth = (panel: HTMLElement, renderedWidth: number) => {
  const stub = jest
    .spyOn(panel, "getBoundingClientRect")
    .mockReturnValue({ width: renderedWidth, height: 600 } as DOMRect);
  return () => stub.mockRestore();
};

const mouseDownOnHandle = async (handle: Element, clientX: number) => {
  await act(async () => {
    handle.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientX }),
    );
  });
};

const mouseMove = async (clientX: number) => {
  await act(async () => {
    document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX }));
  });
};

const mouseUp = async () => {
  await act(async () => {
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  });
};

describe("ResizablePanel drag reconciliation", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    jest.restoreAllMocks();
  });

  const panelWidth = (panel: HTMLElement) => parseInt(panel.style.width, 10);

  it("adopts the rendered width when a drag starts on a shrunk panel", async () => {
    await act(async () => {
      ReactDOM.render(
        <ResizablePanel
          defaultWidth={800}
          minWidth={300}
          maxWidth={800}
          side="right"
          storageKey="chatbot"
        >
          <div />
        </ResizablePanel>,
        container,
      );
    });

    const panel = container.querySelector(".resizable-panel") as HTMLElement;
    // Requested 800px, but the row only had room for 700px.
    expect(panelWidth(panel)).toBe(800);

    const restore = stubRenderedWidth(panel, 700);
    const handle = container.querySelector(".resize-handle") as HTMLElement;
    await mouseDownOnHandle(handle, 500);
    restore();

    // State now matches what was on screen, so the drag starts from 700 and
    // the panel does not jump 100px wider under the pointer.
    expect(panelWidth(panel)).toBe(700);
    expect(localStorage.getItem("panel-width-chatbot")).toBe("700");

    await mouseUp();
  });

  it("reconciles sibling panels too, so their overflow is not redistributed", async () => {
    // Both panels are shrunk; dragging one must not let the other snap back to
    // its requested width and steal the space mid-drag.
    await act(async () => {
      ReactDOM.render(
        <div>
          <ResizablePanel
            defaultWidth={600}
            minWidth={48}
            maxWidth={600}
            side="left"
            storageKey="sidebar"
          >
            <div className="sidebar-child" />
          </ResizablePanel>
          <ResizablePanel
            defaultWidth={800}
            minWidth={300}
            maxWidth={800}
            side="right"
            storageKey="chatbot"
          >
            <div className="chat-child" />
          </ResizablePanel>
        </div>,
        container,
      );
    });

    const sidebar = container
      .querySelector(".sidebar-child")
      ?.closest(".resizable-panel") as HTMLElement;
    const chat = container
      .querySelector(".chat-child")
      ?.closest(".resizable-panel") as HTMLElement;

    expect(panelWidth(sidebar)).toBe(600);
    expect(panelWidth(chat)).toBe(800);

    const restoreSidebar = stubRenderedWidth(sidebar, 520);
    const restoreChat = stubRenderedWidth(chat, 700);

    // Drag the chat panel; the sidebar must reconcile as well.
    await mouseDownOnHandle(
      chat.querySelector(".resize-handle") as HTMLElement,
      500,
    );
    restoreSidebar();
    restoreChat();

    expect(panelWidth(chat)).toBe(700);
    expect(panelWidth(sidebar)).toBe(520);
    expect(localStorage.getItem("panel-width-sidebar")).toBe("520");

    await mouseUp();
  });

  it("leaves a collapsed panel's stored width intact", async () => {
    // A collapsed panel renders at 0 but is driven by forceWidth; adopting 0
    // would destroy the width it restores to on expand.
    await act(async () => {
      ReactDOM.render(
        <ResizablePanel
          defaultWidth={300}
          minWidth={48}
          maxWidth={600}
          side="left"
          storageKey="sidebar"
          forceWidth={0}
          onExpand={() => {}}
        >
          <div />
        </ResizablePanel>,
        container,
      );
    });

    const panel = container.querySelector(".resizable-panel") as HTMLElement;
    expect(panelWidth(panel)).toBe(0);
    expect(localStorage.getItem("panel-width-sidebar")).toBe("300");

    const restore = stubRenderedWidth(panel, 0);
    await mouseDownOnHandle(
      container.querySelector(".resize-handle") as HTMLElement,
      10,
    );
    restore();

    // The pre-collapse width survives.
    expect(localStorage.getItem("panel-width-sidebar")).toBe("300");

    await mouseUp();
  });

  it("tracks the pointer from the reconciled width during the drag", async () => {
    await act(async () => {
      ReactDOM.render(
        <ResizablePanel
          defaultWidth={800}
          minWidth={300}
          maxWidth={800}
          side="left"
          storageKey="sidebar"
        >
          <div />
        </ResizablePanel>,
        container,
      );
    });

    const panel = container.querySelector(".resizable-panel") as HTMLElement;

    const restore = stubRenderedWidth(panel, 700);
    await mouseDownOnHandle(
      container.querySelector(".resize-handle") as HTMLElement,
      700,
    );
    restore();

    expect(panelWidth(panel)).toBe(700);

    // Pointer moves 50px left: the panel follows it rather than tracking from
    // a stale 800px origin.
    await mouseMove(650);
    expect(panelWidth(panel)).toBe(650);

    await mouseUp();
  });

  it("resizes by pointer delta when the panel is offset from the container edge", async () => {
    // App renders the 48px activity-bar host before a `side="left"` sidebar,
    // so the panel does not start at the container's left edge. Deriving the
    // width as `clientX - containerRect.left` would add that 48px offset and
    // jump the panel on the very first move.
    const ACTIVITY_BAR = 48;
    const RENDERED = 700;

    await act(async () => {
      ReactDOM.render(
        <div>
          <div className="activity-bar-host" />
          <ResizablePanel
            defaultWidth={800}
            minWidth={300}
            maxWidth={800}
            side="left"
            storageKey="sidebar"
          >
            <div />
          </ResizablePanel>
        </div>,
        container,
      );
    });

    const panel = container.querySelector(".resizable-panel") as HTMLElement;
    const row = panel.parentElement as HTMLElement;
    jest
      .spyOn(row, "getBoundingClientRect")
      .mockReturnValue({ left: 0, right: 1400, width: 1400 } as DOMRect);

    const restore = stubRenderedWidth(panel, RENDERED);
    // The panel's right edge — and so the handle — sits at 48 + 700 = 748.
    await mouseDownOnHandle(
      container.querySelector(".resize-handle") as HTMLElement,
      ACTIVITY_BAR + RENDERED,
    );
    restore();

    expect(panelWidth(panel)).toBe(RENDERED);

    // The pointer has not moved, so the width must not change. The absolute
    // formula would report 748 here and shove the edge 48px off the pointer.
    await mouseMove(ACTIVITY_BAR + RENDERED);
    expect(panelWidth(panel)).toBe(RENDERED);

    // A real 60px drag moves the edge by exactly 60px.
    await mouseMove(ACTIVITY_BAR + RENDERED - 60);
    expect(panelWidth(panel)).toBe(RENDERED - 60);

    await mouseUp();
  });

  it("inverts the delta for a right-side panel", async () => {
    await act(async () => {
      ReactDOM.render(
        <ResizablePanel
          defaultWidth={800}
          minWidth={300}
          maxWidth={800}
          side="right"
          storageKey="chatbot"
        >
          <div />
        </ResizablePanel>,
        container,
      );
    });

    const panel = container.querySelector(".resizable-panel") as HTMLElement;
    const restore = stubRenderedWidth(panel, 700);
    await mouseDownOnHandle(
      container.querySelector(".resize-handle") as HTMLElement,
      600,
    );
    restore();

    // The handle is on the panel's left edge, so dragging left widens it.
    await mouseMove(540);
    expect(panelWidth(panel)).toBe(760);

    await mouseMove(660);
    expect(panelWidth(panel)).toBe(640);

    await mouseUp();
  });
});
