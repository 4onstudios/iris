import React, { useState, useCallback, useEffect, useRef } from "react";

import Button from "../components/Button";

import "../styles/InputField.css";

type TextFieldRenderProps = {
  submit: () => void;
  value: string;
  hasValue: boolean;
  disabled: boolean;
};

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
  onPaste?: React.ClipboardEventHandler<HTMLTextAreaElement>;
  onPasteMarkdown?: (event: React.ClipboardEvent<HTMLTextAreaElement>) => string | null | undefined;
  onDragEnter?: React.DragEventHandler<HTMLDivElement>;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDragLeave?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: React.DragEventHandler<HTMLDivElement>;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => boolean | void;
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
  onPaste,
  onPasteMarkdown,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  onKeyDown: onCustomKeyDown,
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

  const resizeTextarea = useCallback(() => {
    if (!textareaRef.current) {
      return;
    }

    const textarea = textareaRef.current;
    const computedMaxHeight = window.getComputedStyle(textarea).maxHeight;
    const maxHeight = Number.parseFloat(computedMaxHeight);

    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(
      textarea.scrollHeight,
      Number.isFinite(maxHeight) ? maxHeight : textarea.scrollHeight,
    )}px`;
  }, []);

  useEffect(() => {
    resizeTextarea();
  }, [value, resizeTextarea]);

  const onChange = useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setCurrentValue(event.target.value);
  }, [setCurrentValue]);

  const insertTextAtSelection = useCallback((text: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setCurrentValue(`${value}${text}`);
      return;
    }

    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    textarea.setRangeText(text, start, end, "end");
    setCurrentValue(textarea.value);
  }, [setCurrentValue, value]);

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

  const handlePaste = useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      onPaste?.(event);
      if (event.defaultPrevented) {
        return;
      }

      const transformedText = onPasteMarkdown?.(event);
      if (typeof transformedText === "string") {
        event.preventDefault();
        insertTextAtSelection(transformedText);
      }
    },
    [insertTextAtSelection, onPaste, onPasteMarkdown],
  );

  const hasValue = value.trim() !== "";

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

        <textarea
          id="inputFieldValue"
          className={textareaClassName}
          tabIndex={0}
          ref={textareaRef}
          rows={rows}
          placeholder={placeholder}
          onChange={onChange}
          value={value}
          onKeyDown={onKeyDown}
          onPaste={handlePaste}
          disabled={disabled}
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
