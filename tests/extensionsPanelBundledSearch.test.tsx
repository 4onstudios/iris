import React from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";

jest.mock("../src/extensions/irisRuntime", () => ({
  getIrisExtensionRuntime: () => ({
    host: {
      listExtensions: () => [{
        manifest: { id: "iris.document-info", name: "Document Info" },
        status: "active",
      }],
      listCommands: () => [],
      onDidChangeExtensions: () => ({ dispose: () => {} }),
    },
  }),
  onIrisExtensionRuntime: () => () => {},
}));
jest.mock("../src/library/fileSystemDB", () => ({
  loadExtensionStatuses: async () => ({}),
  saveExtensionStatus: async () => {},
}));
jest.mock("../src/library/tauri", () => ({ isTauri: () => false }));

import ExtensionsPanel from "../src/components/ExtensionsPanel";

describe("ExtensionsPanel bundled search", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
  });

  it("does not show an empty state when only a bundled module matches", async () => {
    await act(async () => {
      ReactDOM.render(<ExtensionsPanel />, container);
    });
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Filter extensions"]');
    expect(input).not.toBeNull();
    await act(async () => {
      input!.value = "iris.document-info";
      Simulate.change(input!);
    });
    expect(container.querySelector('[aria-label="Bundled extension modules"]')?.textContent)
      .toContain("Document Info");
    expect(container.textContent).not.toContain("No extensions match this filter.");
  });
});
