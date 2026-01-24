import React, { useState } from "react";
import "../styles/CommandConfirmation.css";

/**
 * Component to display command confirmation in chat
 * Shows the command to be executed with Run/Skip buttons
 */
export const CommandConfirmationMessage = ({ command, onApprove, onSkip }) => {
  const [isProcessing, setIsProcessing] = useState(false);

  const handleApprove = async () => {
    setIsProcessing(true);
    try {
      await onApprove();
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSkip = async () => {
    setIsProcessing(true);
    try {
      await onSkip();
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="command-confirmation">
      <div className="confirmation-header">
        <span className="confirmation-icon">⚠️</span>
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
