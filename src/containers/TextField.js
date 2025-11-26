import React, { useState, useCallback } from "react";
import { motion } from "framer-motion";

import Button from "../components/Button";
import { Send } from "../components/icons";

import "../styles/InputField.css";

const TextField = ({
  placeholder,
  submitLabel,
  onSubmit,
  disabled = false,
}) => {
  const [value, setValue] = useState("");

  const onChange = useCallback((event) => {
    setValue(event.target.value);
  }, []);

  const onSubmitInput = useCallback(() => {
    if (value === "" || disabled) {
      return;
    }

    onSubmit(value);
    setValue("");
  }, [value, onSubmit, disabled]);

  const onKeyDown = useCallback(
    (event) => {
      const code = event.keyCode || event.which;

      if (code === 13 && !event.shiftKey) {
        event.preventDefault();
        onSubmitInput();
      } else if (code === 13 && event.shiftKey) {
        event.preventDefault();
        setValue(`${value}\n`);
      }
    },
    [onSubmitInput]
  );

  return (
    <div id="inputField">
      <div id="inputFieldArea">
        <textarea
          id="inputFieldValue"
          tabIndex={0}
          rows={1}
          placeholder={placeholder}
          onChange={onChange}
          value={value}
          onKeyDown={onKeyDown}
          disabled={disabled}
        />
        <Button
          id="sendInputButton"
          isPrimary
          onClick={onSubmitInput}
          disabled={disabled}
        >
          {submitLabel}
        </Button>
      </div>
    </div>
  );
};

export default TextField;
