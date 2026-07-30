import React, { useCallback, useEffect, useRef } from "react";
import {
  ComposerPrimitive,
  ThreadPrimitive,
  useAui,
} from "@assistant-ui/react";

import { FileText } from "../components/icons";

export type ComposerContextValue = string | number | boolean;

export type ComposerContextItem = {
  key: string;
  value: ComposerContextValue;
};

export type ComposerContextActionMap = Record<string, () => void>;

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

type TextFieldComposerBridgeProps = {
  value: string;
  placeholder?: string;
  disabled: boolean;
  rows: number;
  textareaClassName?: string;
  textareaRef: React.MutableRefObject<HTMLTextAreaElement | null>;
  onValueChange?: (value: string) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: React.ClipboardEventHandler<HTMLTextAreaElement>;
  composerContextItems?: ComposerContextItem[];
  composerContextActions?: ComposerContextActionMap;
  composerContextSummary?: string;
  composerDataAttributes?: Record<string, string>;
};

const TextFieldComposerBridge = ({
  value,
  placeholder,
  disabled,
  rows,
  textareaClassName,
  textareaRef,
  onValueChange,
  onKeyDown,
  onPaste,
  composerContextItems,
  composerContextActions,
  composerContextSummary,
  composerDataAttributes,
}: TextFieldComposerBridgeProps) => {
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
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="none"
          data-gramm="false"
          submitMode="none"
          onChange={handleChange}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
      </ComposerPrimitive.Root>
    </ThreadPrimitive.ViewportProvider>
  );
};

export default TextFieldComposerBridge;
