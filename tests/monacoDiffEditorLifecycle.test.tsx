import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import type { DiffEditorProps } from "@monaco-editor/react";

const mockEvents: string[] = [];
const mockProps: DiffEditorProps[] = [];

jest.mock("@monaco-editor/react", () => ({
  DiffEditor: (props: DiffEditorProps) => {
    mockProps.push(props);
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(() => {
      let attached = true;
      const dispose = (side: string) => () => {
        if (attached) throw new Error("TextModel got disposed before DiffEditorWidget model got reset");
        mockEvents.push(`dispose:${side}`);
      };
      const models = {
        original: { dispose: dispose("original") },
        modified: { dispose: dispose("modified") },
      };
      const instance = {
        getModel: () => attached ? models : null,
        setModel: (model: null) => {
          if (model !== null) throw new Error("Expected model reset");
          attached = false;
          mockEvents.push("detach");
        },
      };
      // Only the lifecycle methods used by this wrapper are needed by this adapter mock.
      props.onMount?.(
        instance as Parameters<NonNullable<DiffEditorProps["onMount"]>>[0],
        {} as Parameters<NonNullable<DiffEditorProps["onMount"]>>[1],
      );
      return () => {
        if (!props.keepCurrentOriginalModel) models.original.dispose();
        if (!props.keepCurrentModifiedModel) models.modified.dispose();
        attached = false;
        mockEvents.push("widget-dispose");
      };
    }, []);
    return null;
  },
}));

import MonacoDiffEditor from "../src/components/MonacoDiffEditor";

describe("Monaco diff model lifecycle", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockEvents.length = 0;
    mockProps.length = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("detaches before disposing both models on unmount", () => {
    const onMount = jest.fn();
    act(() => root.render(<MonacoDiffEditor original="old" modified="new" onMount={onMount} />));
    expect(onMount).toHaveBeenCalledTimes(1);
    expect(mockProps[0].original).toBe("old");
    expect(mockProps[0].modified).toBe("new");
    act(() => root.render(null));
    expect(mockEvents).toEqual(["detach", "dispose:original", "dispose:modified", "widget-dispose"]);
  });

  it("cleans up a keyed replacement without unmounting its parent", () => {
    act(() => root.render(<MonacoDiffEditor key="first" original="old" modified="new" />));
    act(() => root.render(<MonacoDiffEditor key="second" original="old" modified="next" />));
    expect(mockEvents).toEqual(["detach", "dispose:original", "dispose:modified", "widget-dispose"]);
    act(() => root.render(null));
    expect(mockEvents.filter(event => event === "dispose:original")).toHaveLength(2);
    expect(mockEvents.filter(event => event === "dispose:modified")).toHaveLength(2);
  });

  it("handles StrictMode effect replay without disposing attached models", () => {
    act(() => root.render(
      <React.StrictMode><MonacoDiffEditor original="old" modified="new" /></React.StrictMode>,
    ));
    act(() => root.render(null));
    expect(mockEvents.filter(event => event === "detach")).toHaveLength(2);
    expect(mockEvents.filter(event => event === "dispose:original")).toHaveLength(2);
    expect(mockEvents.filter(event => event === "dispose:modified")).toHaveLength(2);
  });
});
