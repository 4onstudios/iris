import React from "react";
import MonacoEditor from "@monaco-editor/react";
import type { Monaco } from "@monaco-editor/react";
import type * as MonacoType from "monaco-editor";
import { Spinner } from "./icons";
import { toFileUri } from "../library/monacoFileUri";

export const MONACO_LOADING_SPINNER = (
  <div className="monaco-loading-spinner" aria-label="Loading editor">
    <Spinner />
  </div>
);

type MonacoTabEditorProps = {
  tabPath: string;
  language: string;
  theme: string;
  value: string;
  height?: string | number;
  options: MonacoType.editor.IStandaloneEditorConstructionOptions;
  keepCurrentModel?: boolean;
  beforeMount?: (monaco: Monaco) => void;
  onMount?: (editor: MonacoType.editor.IStandaloneCodeEditor, monaco: Monaco) => void;
  loading?: React.ReactNode;
};

const MonacoTabEditor = ({
  tabPath,
  language,
  theme,
  value,
  height = "100%",
  options,
  keepCurrentModel,
  beforeMount,
  onMount,
  loading,
}: MonacoTabEditorProps) => {
  return (
    <MonacoEditor
      path={toFileUri(tabPath)}
      height={height}
      language={language}
      theme={theme}
      beforeMount={beforeMount}
      value={value}
      onMount={onMount}
      options={options}
      keepCurrentModel={keepCurrentModel ?? true}
      loading={loading ?? MONACO_LOADING_SPINNER}
    />
  );
};

export default MonacoTabEditor;