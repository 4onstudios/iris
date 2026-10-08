import React, { useEffect, useRef } from "react";
import { DiffEditor } from "@monaco-editor/react";
import type { DiffEditorProps, DiffOnMount } from "@monaco-editor/react";
import type { editor } from "monaco-editor";

type Props = Omit<DiffEditorProps, "keepCurrentOriginalModel" | "keepCurrentModifiedModel">;

const MonacoDiffEditor = ({ onMount, ...props }: Props) => {
  const instanceRef = useRef<{
    editor: editor.IStandaloneDiffEditor;
    models: editor.IDiffEditorModel | null;
  } | null>(null);

  useEffect(() => () => {
    const instance = instanceRef.current;
    instanceRef.current = null;
    if (!instance) return;

    // The React adapter disposes models before the widget. Detach first instead.
    instance.editor.setModel(null);
    instance.models?.original.dispose();
    if (instance.models?.modified !== instance.models?.original) {
      instance.models?.modified.dispose();
    }
  }, []);

  const handleMount: DiffOnMount = (instance, monaco) => {
    instanceRef.current = { editor: instance, models: instance.getModel() };
    onMount?.(instance, monaco);
  };

  return (
    <DiffEditor
      {...props}
      keepCurrentOriginalModel
      keepCurrentModifiedModel
      onMount={handleMount}
    />
  );
};

export default MonacoDiffEditor;
