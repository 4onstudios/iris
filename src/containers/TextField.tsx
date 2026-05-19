import React, { useState, useCallback, useEffect, useRef } from "react";

import Button from "../components/Button";

import "../styles/InputField.css";

const TextField = ({
  placeholder,
  submitLabel,
  onSubmit,
  disabled = false,
  topContent,
  footerContent,
  containerClassName = "",
  areaClassName = "",
  textareaClassName = "",
  rows = 3,
  onPaste = undefined as React.ClipboardEventHandler<HTMLTextAreaElement> | undefined,
  onDragOver = undefined as React.DragEventHandler<HTMLDivElement> | undefined,
  onDrop = undefined as React.DragEventHandler<HTMLDivElement> | undefined,
}) => {
  const [value, setValue] = useState("");
  const textareaRef = useRef(null);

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

  const onChange = useCallback((event) => {
    setValue(event.target.value);
  }, []);

  const hasValue = value.trim() !== "";

  const onSubmitInput = useCallback(() => {
    if (!hasValue || disabled) {
      return;
    }

    onSubmit(value.trimEnd());
    setValue("");
  }, [hasValue, value, onSubmit, disabled]);

  const onKeyDown = useCallback(
    (event) => {
      const isComposing =
        event.isComposing ||
        event.nativeEvent?.isComposing ||
        event.keyCode === 229 ||
        event.nativeEvent?.keyCode === 229;

      if (isComposing) {
        return;
      }

      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        onSubmitInput();
      }
    },
    [onSubmitInput],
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
      <div id="inputFieldArea" className={areaClassName} onDragOver={onDragOver} onDrop={onDrop}>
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
          onPaste={onPaste}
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
