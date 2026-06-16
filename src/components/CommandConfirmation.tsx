import React, { useState, useEffect, useRef } from "react";
import { Warning } from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import "../styles/CommandConfirmation.css";

/**
 * Component to display command confirmation in chat
 * Shows the command to be executed with Run/Skip buttons
 */
export const CommandConfirmationMessage = ({ command, onApprove, onSkip }) => {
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

  const runLabel = isProcessing ? "Running..." : "Run";

  return (
    <div
      className="command-confirmation"
      ref={containerRef}
      tabIndex={-1}
      aria-label="Command confirmation"
    >
      <div className="confirmation-header">
        <Warning className="confirmation-icon" width={ICON_SIZE.section} height={ICON_SIZE.section} />
        <span className="confirmation-title">Command Confirmation</span>
      </div>

      <div className="command-to-execute">
        <code>{command}</code>
      </div>

      <div className="confirmation-actions">
        <button
          className="btn-run"
          onClick={handleApprove}
          disabled={isProcessing}
          title="Execute the command"
          autoFocus
        >
          {runLabel}
        </button>
        <button
          className="btn-run"
          onClick={handleApprove}
          disabled={isProcessing}
          title="Execute the command again"
        >
          Try Again
        </button>
        <button
          className="btn-skip"
          onClick={handleSkip}
          disabled={isProcessing}
          title="Skip this command"
        >
          {isProcessing ? "Skipping..." : "Skip"}
        </button>
      </div>
    </div>
  );
};

export default CommandConfirmationMessage;
