/**
 * @jest-environment jsdom
 *
 * Regression test for the QuotaExceededError crash: ResizablePanel persists
 * its width to localStorage in a passive effect that runs on mount whenever
 * a `storageKey` is provided (as it always is for the sidebar/chatbot panels
 * rendered by <App>). If localStorage.setItem throws, that error must not
 * propagate out of the effect and tear down the component tree.
 */
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";

jest.mock("../src/styles/ResizablePanel.css", () => ({}), { virtual: true });

import ResizablePanel from "../src/components/ResizablePanel";

describe("ResizablePanel resilience to localStorage quota errors", () => {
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
      ReactDOM.render(
        <ResizablePanel
          defaultWidth={300}
          minWidth={100}
          maxWidth={600}
          side="left"
          storageKey="sidebar"
        >
          <div className="panel-child" />
        </ResizablePanel>,
        container,
      );
    });

    // The persistence effect ran (and threw internally) but was caught.
    expect(setItemSpy).toHaveBeenCalledWith("panel-width-sidebar", "300");
    expect(container.querySelector(".resizable-panel")).not.toBeNull();
    expect(container.querySelector(".panel-child")).not.toBeNull();
  });
});
