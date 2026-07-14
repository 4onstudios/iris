import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import {
  ComposerPrimitive,
  ThreadPrimitive,
  useAui,
} from "@assistant-ui/react";

import Button from "../components/Button";
import { FileText } from "../components/icons";

import "../styles/InputField.css";

type TextFieldRenderProps = {
  submit: () => void;
  value: string;
  hasValue: boolean;
  disabled: boolean;
};

type ComposerContextValue = string | number | boolean;
type ComposerContextItem = {
  key: string;
  value: ComposerContextValue;
};

type ComposerContextDisplayItem = {
  id: string;
  actionKey: string;
  label: string;
  value: string;
  title: string;
  ariaLabel?: string;
  helperHint?: string;
  isEmpty?: boolean;
  isCount?: boolean;
  isZeroCount?: boolean;
  showIcon?: boolean;
  isCompactField?: boolean;
};

type ComposerContextActionMap = Record<string, () => void>;

type TextFieldProps = {
  placeholder?: string;
  submitLabel: React.ReactNode;
  onSubmit: (value: string) => void;
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  topContent?: React.ReactNode | ((props: TextFieldRenderProps) => React.ReactNode);
  footerContent?: React.ReactNode | ((props: TextFieldRenderProps) => React.ReactNode);
  containerClassName?: string;
  areaClassName?: string;
  textareaClassName?: string;
  rows?: number;
  onDragEnter?: React.DragEventHandler<HTMLDivElement>;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDragLeave?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: React.DragEventHandler<HTMLDivElement>;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => boolean | void;
  composerContextData?: Record<string, ComposerContextValue | null | undefined>;
  composerContextActions?: ComposerContextActionMap;
};

type AssistantComposerInputBridgeProps = {
  value: string;
  placeholder?: string;
  disabled: boolean;
  rows: number;
  textareaClassName?: string;
  textareaRef: React.MutableRefObject<HTMLTextAreaElement | null>;
  onValueChange?: (value: string) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  composerContextItems?: ComposerContextItem[];
  composerContextActions?: ComposerContextActionMap;
  composerContextSummary?: string;
  composerDataAttributes?: Record<string, string>;
};

const AssistantComposerInputBridge = ({
  value,
  placeholder,
  disabled,
  rows,
  textareaClassName,
  textareaRef,
  onValueChange,
  onKeyDown,
  composerContextItems,
  composerContextActions,
  composerContextSummary,
  composerDataAttributes,
}: AssistantComposerInputBridgeProps) => {
  return (
    <AssistantComposerInputBridgeInner
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      rows={rows}
      textareaClassName={textareaClassName}
      textareaRef={textareaRef}
      onValueChange={onValueChange}
      onKeyDown={onKeyDown}
      composerContextItems={composerContextItems}
      composerContextActions={composerContextActions}
      composerContextSummary={composerContextSummary}
      composerDataAttributes={composerDataAttributes}
    />
  );
};

const AssistantComposerInputBridgeInner = ({
  value,
  placeholder,
  disabled,
  rows,
  textareaClassName,
  textareaRef,
  onValueChange,
  onKeyDown,
  composerContextItems,
  composerContextActions,
  composerContextSummary,
  composerDataAttributes,
}: AssistantComposerInputBridgeProps) => {
  const aui = useAui();
  const lastBridgeValueRef = useRef<string | null>(null);

  useEffect(() => {
    // Hydrate assistant-ui composer when parent-driven value changes (e.g. queued prompt load).
    if (lastBridgeValueRef.current !== value) {
      lastBridgeValueRef.current = value;
      aui.thread().composer().setText(value);
    }
  }, [aui, value]);

  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      const nextValue = event.target.value;
      lastBridgeValueRef.current = nextValue;
      onValueChange?.(nextValue);
    },
    [onValueChange],
  );

  return (
    <ThreadPrimitive.ViewportProvider>
      <ComposerPrimitive.Root
        onSubmit={(event) => event.preventDefault()}
        aria-label={
          composerContextSummary
            ? `Chat composer. Context: ${composerContextSummary}`
            : "Chat composer"
        }
        data-composer-has-context={composerContextSummary ? "true" : "false"}
        {...composerDataAttributes}
      >
        {composerContextItems && composerContextItems.length > 0 ? (
          <div className="composer-context-area" aria-label="Composer context">
            {composerContextItems.map((item) => {
              const normalizedKey = item.key.trim().toLowerCase();
              let displayItem: ComposerContextDisplayItem = {
                id: item.key,
                actionKey: item.key,
                label: item.key,
                value: String(item.value),
                title: `${item.key}: ${String(item.value)}`,
              };

              if (normalizedKey === "currentfile") {
                const rawValue = String(item.value).trim();
                const hasFile = rawValue.length > 0 && rawValue !== "none";
                displayItem = {
                  id: "currentFile",
                  actionKey: item.key,
                  label: "File",
                  value: hasFile ? rawValue : "Pick file",
                  title: hasFile
                    ? `Current file: ${rawValue}`
                    : "No active file. Click to pick a file for context",
                  isEmpty: !hasFile,
                };
              }

              if (normalizedKey === "contextfiles") {
                const parsedCount = Number.parseInt(String(item.value), 10);
                const count = Number.isFinite(parsedCount) && parsedCount >= 0
                  ? parsedCount
                  : 0;
                displayItem = {
                  id: "contextFiles",
                  actionKey: item.key,
                  label: "Add context",
                  value: String(count),
                  helperHint: "workspace + external",
                  title:
                    count > 0
                      ? `${count} file${count === 1 ? "" : "s"} in context. Click to add more, including files outside the workspace`
                      : "Add context from the workspace or files outside the workspace",
                  ariaLabel:
                    count > 0
                      ? `Add context. ${count} file${count === 1 ? "" : "s"} currently in context. You can add files from the workspace or outside the workspace.`
                      : "Add context. No files currently in context. Add files from the workspace or outside the workspace.",
                  isEmpty: count === 0,
                  isCount: true,
                  isZeroCount: count === 0,
                  showIcon: true,
                  isCompactField: true,
                };
              }

              const chipAction = composerContextActions?.[displayItem.actionKey];

              return (
                <button
                  type="button"
                  key={`composer-context-${displayItem.id}`}
                  className={`composer-context-chip ${displayItem.isCompactField ? "composer-context-chip--compact" : ""} ${chipAction ? "is-interactive" : ""} ${displayItem.isEmpty ? "empty" : ""}`.trim()}
                  title={displayItem.title}
                  onClick={chipAction}
                  disabled={!chipAction}
                  aria-label={displayItem.ariaLabel || displayItem.title}
                >
                  {displayItem.showIcon ? (
                    <span className="composer-context-badge-icon" aria-hidden="true">
                      <FileText className="composer-context-badge-icon-svg" width={14} height={14} />
                      {displayItem.isCount && !displayItem.isZeroCount ? (
                        <span
                          className={`composer-context-badge-count ${displayItem.isZeroCount ? "composer-context-badge-count-zero" : "composer-context-badge-count-active"}`.trim()}
                        >
                          {displayItem.value}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                  <span className="composer-context-chip-key">{displayItem.label}</span>
                  {displayItem.helperHint ? (
                    <span className="composer-context-chip-hint">{displayItem.helperHint}</span>
                  ) : null}
                  {!displayItem.isCount ? (
                    <span className="composer-context-chip-value">
                      {displayItem.value}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}
        <ComposerPrimitive.Input
          id="inputFieldValue"
          className={textareaClassName}
          ref={(node) => {
            textareaRef.current = node;
          }}
          minRows={rows}
          maxRows={12}
          placeholder={placeholder}
          disabled={disabled}
          submitMode="none"
          onChange={handleChange}
          onKeyDown={onKeyDown}
        />
      </ComposerPrimitive.Root>
    </ThreadPrimitive.ViewportProvider>
  );
};

const TextField = ({
  placeholder,
  submitLabel,
  onSubmit,
  value: controlledValue,
  onValueChange,
  disabled = false,
  topContent,
  footerContent,
  containerClassName = "",
  areaClassName = "",
  textareaClassName = "",
  rows = 3,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  onKeyDown: onCustomKeyDown,
  composerContextData,
  composerContextActions,
}: TextFieldProps) => {
  const [internalValue, setInternalValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isControlled = typeof controlledValue === "string";
  const value = isControlled ? controlledValue : internalValue;

  const setCurrentValue = useCallback(
    (nextValue: string) => {
      if (!isControlled) {
        setInternalValue(nextValue);
      }
      onValueChange?.(nextValue);
    },
    [isControlled, onValueChange],
  );

  const getIndentationConfig = useCallback(() => {
    // Optional composer indentation preferences.
    // Defaults to 2-space soft tabs for chat-friendly editing.
    if (typeof window === "undefined") {
      return { insertSpaces: true, tabSize: 2 };
    }

    try {
      const storedInsertSpaces = window.localStorage.getItem("settings.composerInsertSpaces");
      const storedTabSize = window.localStorage.getItem("settings.composerTabSize");

      const insertSpaces =
        storedInsertSpaces === null ? true : storedInsertSpaces !== "false";
      const parsedTabSize = Number.parseInt(storedTabSize || "2", 10);
      const tabSize = Number.isFinite(parsedTabSize)
        ? Math.min(Math.max(parsedTabSize, 1), 8)
        : 2;

      return { insertSpaces, tabSize };
    } catch {
      return { insertSpaces: true, tabSize: 2 };
    }
  }, []);

  const indentSelectedLines = useCallback((outdent = false) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return false;
    }

    const { insertSpaces, tabSize } = getIndentationConfig();
    const indentUnit = insertSpaces ? " ".repeat(tabSize) : "\t";
    const currentValue = textarea.value;
    const selectionStart = textarea.selectionStart ?? 0;
    const selectionEnd = textarea.selectionEnd ?? 0;

    // Collapsed cursor + indent -> insert tab at caret (editor-like)
    if (!outdent && selectionStart === selectionEnd) {
      textarea.setRangeText(indentUnit, selectionStart, selectionEnd, "end");
      setCurrentValue(textarea.value);
      return true;
    }

    const blockStart = currentValue.lastIndexOf("\n", Math.max(0, selectionStart - 1)) + 1;
    const blockEndCandidate = currentValue.indexOf("\n", selectionEnd);
    const blockEnd = blockEndCandidate === -1 ? currentValue.length : blockEndCandidate;
    const blockText = currentValue.slice(blockStart, blockEnd);
    const lines = blockText.split("\n");

    const transformedLines = outdent
      ? lines.map((line) => {
          if (line.startsWith(indentUnit)) return line.slice(indentUnit.length);
          if (line.startsWith("\t")) return line.slice(1);
          if (insertSpaces) {
            const leadingSpaces = line.match(/^ +/)?.[0].length ?? 0;
            const spacesToRemove = Math.min(leadingSpaces, tabSize);
            if (spacesToRemove > 0) return line.slice(spacesToRemove);
          }
          if (line.startsWith("  ")) return line.slice(2);
          if (line.startsWith(" ")) return line.slice(1);
          return line;
        })
      : lines.map((line) => `${indentUnit}${line}`);

    const transformedBlock = transformedLines.join("\n");
    const nextValue =
      currentValue.slice(0, blockStart) +
      transformedBlock +
      currentValue.slice(blockEnd);

    setCurrentValue(nextValue);

    // Keep the transformed lines selected, like editors do.
    const nextStart = blockStart;
    const nextEnd = blockStart + transformedBlock.length;
    requestAnimationFrame(() => {
      if (!textareaRef.current) {
        return;
      }
      textareaRef.current.selectionStart = nextStart;
      textareaRef.current.selectionEnd = nextEnd;
    });

    return true;
  }, [getIndentationConfig, setCurrentValue]);

  const hasValue = value.trim() !== "";

  const composerContextItems = useMemo(() => {
    if (!composerContextData) {
      return [] as ComposerContextItem[];
    }

    return Object.entries(composerContextData)
      .filter((entry): entry is [string, ComposerContextValue] => {
        const [, rawValue] = entry;
        return (
          rawValue !== undefined &&
          rawValue !== null &&
          (typeof rawValue === "string" ||
            typeof rawValue === "number" ||
            typeof rawValue === "boolean")
        );
      })
      .map(([key, value]) => ({ key, value }));
  }, [composerContextData]);

  const composerContextSummary = useMemo(() => {
    if (composerContextItems.length === 0) {
      return "";
    }

    return composerContextItems
      .map(({ key, value: rawValue }) => `${key}: ${String(rawValue)}`)
      .join(" | ");
  }, [composerContextItems]);

  const composerDataAttributes = useMemo(() => {
    if (composerContextItems.length === 0) {
      return undefined;
    }

    const normalized = composerContextItems.map(({ key, value: rawValue }) => {
      const attributeKey = key
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      return [
        `data-composer-context-${attributeKey || "value"}`,
        String(rawValue),
      ] as const;
    });

    return Object.fromEntries(normalized);
  }, [composerContextItems]);

  const onSubmitInput = useCallback(() => {
    if (!hasValue || disabled) {
      return;
    }

    onSubmit(value.trimEnd());
    setCurrentValue("");
  }, [hasValue, value, onSubmit, disabled, setCurrentValue]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      const isHandledByParent = onCustomKeyDown?.(event);
      if (isHandledByParent === true || event.defaultPrevented) {
        return;
      }

      const isComposing =
        event.nativeEvent?.isComposing ||
        event.keyCode === 229 ||
        event.nativeEvent?.keyCode === 229;

      if (isComposing) {
        return;
      }

      if (event.key === "Tab") {
        event.preventDefault();
        indentSelectedLines(event.shiftKey);
        return;
      }

      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        onSubmitInput();
      }
    },
    [indentSelectedLines, onCustomKeyDown, onSubmitInput],
  );

  const resolvedFooterContent =
    typeof footerContent === "function"
      ? footerContent({
          submit: onSubmitInput,
          value,
          hasValue,
          disabled,
        })
      : footerContent;

  const resolvedTopContent =
    typeof topContent === "function"
      ? topContent({
          submit: onSubmitInput,
          value,
          hasValue,
          disabled,
        })
      : topContent;

  return (
    <div id="inputField" className={containerClassName}>
      <div
        id="inputFieldArea"
        className={areaClassName}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {resolvedTopContent ? (
          <div className="inputFieldTopContent">{resolvedTopContent}</div>
        ) : null}

        <AssistantComposerInputBridge
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          rows={rows}
          textareaClassName={textareaClassName}
          textareaRef={textareaRef}
          onValueChange={setCurrentValue}
          onKeyDown={onKeyDown}
          composerContextItems={composerContextItems}
          composerContextActions={composerContextActions}
          composerContextSummary={composerContextSummary}
          composerDataAttributes={composerDataAttributes}
        />

        {resolvedFooterContent ? (
          <div className="inputFieldFooter">{resolvedFooterContent}</div>
        ) : (
          <Button
            id="sendInputButton"
            isPrimary
            onClick={onSubmitInput}
            isDisabled={disabled}
          >
            {submitLabel}
          </Button>
        )}
      </div>
    </div>
  );
};

export default TextField;
