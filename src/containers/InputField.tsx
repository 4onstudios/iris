import React, { useState, useCallback } from "react";
import { motion } from "framer-motion";

import Button from "../components/Button";
import { Send } from "../components/icons";
import { ICON_SIZE } from "../library/iconSizes";

import "../styles/InputField.css";

const InputField = ({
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
      const isComposing =
        event.isComposing ||
        event.nativeEvent?.isComposing ||
        event.keyCode === 229 ||
        event.nativeEvent?.keyCode === 229;

      if (isComposing) {
        return;
      }

      if (event.key === "Enter" && !event.shiftKey) {
        onSubmitInput();
      }
    },
    [onSubmitInput],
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
              <Send className="sendMessageIcon" width={ICON_SIZE.metric} height={ICON_SIZE.metric} />
            </motion.div>
          ))}
        </div>
      ) : null}
      <div id="inputFieldArea">
        <input
          id="inputFieldValue"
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

export default InputField;
