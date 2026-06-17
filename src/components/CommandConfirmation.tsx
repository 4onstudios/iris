import React, { useState, useEffect, useRef } from "react";
import { CheckMark, Close, Warning } from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import "../styles/CommandConfirmation.css";

type CommandConfirmationMode = "command" | "question";

type CommandConfirmationMessageProps = {
  command: string;
  onApprove: () => Promise<void> | void;
  onSkip: () => Promise<void> | void;
  mode?: CommandConfirmationMode;
};

/**
 * Component to display command confirmation in chat
 * Shows the command to be executed with Run/Skip buttons
 */
export const CommandConfirmationMessage = ({
  command,
  onApprove,
  onSkip,
  mode = "command",
}: CommandConfirmationMessageProps) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const isMountedRef = useRef(true);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isProcessing) {
        return;
      }

      const activeElement = document.activeElement as HTMLElement | null;
      const isInsideConfirmation =
        !!activeElement && !!containerRef.current?.contains(activeElement);

      if (!isInsideConfirmation) {
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void handleApprove();
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        void handleSkip();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isProcessing]);

  const handleApprove = async () => {
    setIsProcessing(true);
    try {
      await onApprove();
    } finally {
      // Only update state if component is still mounted
      if (isMountedRef.current) {
        setIsProcessing(false);
      }
    }
  };

  const handleSkip = async () => {
    setIsProcessing(true);
    try {
      await onSkip();
    } finally {
      // Only update state if component is still mounted
      if (isMountedRef.current) {
        setIsProcessing(false);
      }
    }
  };

  const isQuestionMode = mode === "question";
  const runLabel = isProcessing
    ? isQuestionMode
      ? "Running..."
      : "Allowing..."
    : isQuestionMode
      ? "Run"
      : "Allow";
  const skipLabel = isProcessing ? "Skipping..." : "Skip";
  const confirmationTitle = isQuestionMode ? "Question" : "Run command in terminal?";
  const runTitle = isQuestionMode ? "Proceed with this option" : "Execute the command";
  const skipTitle = isQuestionMode ? "Skip this option" : "Skip this command";

  return (
    <div
      className={`command-confirmation ${isQuestionMode ? "command-confirmation--question" : "command-confirmation--command"}`.trim()}
      ref={containerRef}
      tabIndex={-1}
      aria-label="Command confirmation"
    >
      <div className="confirmation-header">
        <Warning className="confirmation-icon" width={ICON_SIZE.section} height={ICON_SIZE.section} />
        <span className="confirmation-title">{confirmationTitle}</span>
      </div>

      <div className="command-to-execute">
        <code>{command}</code>
      </div>

      <div className="confirmation-actions">
        <button
          className="btn-run"
          onClick={handleApprove}
          disabled={isProcessing}
          title={runTitle}
          autoFocus
        >
          <CheckMark
            className="confirmation-button-icon"
            width={14}
            height={14}
            aria-hidden="true"
          />
          <span>{runLabel}</span>
        </button>
        <button
          className="btn-skip"
          onClick={handleSkip}
          disabled={isProcessing}
          title={skipTitle}
        >
          <Close
            className="confirmation-button-icon"
            width={14}
            height={14}
            aria-hidden="true"
          />
          <span>{skipLabel}</span>
        </button>
      </div>
    </div>
  );
};

export default CommandConfirmationMessage;
