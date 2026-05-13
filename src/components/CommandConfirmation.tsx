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

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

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

  return (
    <div className="command-confirmation">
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
        >
          {isProcessing ? "Running..." : "Run"}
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
