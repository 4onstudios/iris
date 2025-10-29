import React, { useState, useCallback } from "react";
import { motion } from "framer-motion";

import Button from "../components/Button";
import { Send } from "../components/icons";

import "../styles/InputField.css";

const TextField = ({
  placeholder,
  submitLabel,
  onSubmitSuggested,
  suggestedMessages,
  onSubmit,
}) => {
  const [value, setValue] = useState("");

  const onChange = useCallback((event) => {
    setValue(event.target.value);
  }, []);

  const onSubmitInput = useCallback(() => {
    if (value === "") {
      return;
    }

    onSubmit(value);
    setValue("");
  }, [value, onSubmit]);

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
      {suggestedMessages.length !== 0 ? (
        <div id="suggestedMessages">
          {suggestedMessages.map((suggestedMessage, index) => (
            <motion.div
              key={index}
              initial={{
                translateY: 50 * (suggestedMessages.length - index),
                opacity: 0.0,
              }}
              animate={{ translateY: 0, opacity: 1.0 }}
              transition={{ duration: 0.5, delay: 0.5 * index }}
              className="suggestedMessage"
              onClick={() => onSubmitSuggested(suggestedMessage)}
            >
              <span>{suggestedMessage.preview}</span>
              <Send className="sendMessageIcon" width={20} height={20} />
            </motion.div>
          ))}
        </div>
      ) : null}
      <div id="inputFieldArea">
        <textarea
          id="inputFieldValue"
          tabIndex={0}
          rows={1}
          placeholder={placeholder}
          onChange={onChange}
          value={value}
          onKeyDown={onKeyDown}
        />
        <Button id="sendInputButton" isPrimary onClick={onSubmitInput}>
          {submitLabel}
        </Button>
      </div>
    </div>
  );
};

export default TextField;
