import React, { useState, useEffect, useRef } from "react";
import { CheckMark, ChevronRight, CircleOutline, Close } from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import "../styles/CommandConfirmation.css";

type CommandConfirmationMode = "command" | "question";

type CommandConfirmationMessageProps = {
  command: string;
  onApprove: () => Promise<void> | void;
  onSkip: () => Promise<void> | void;
  onAlwaysAllow?: () => Promise<void> | void;
  description?: string;
  pendingCount?: number;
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
  onAlwaysAllow,
  description,
  pendingCount = 1,
  mode = "command",
}: CommandConfirmationMessageProps) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [isAllowMenuOpen, setIsAllowMenuOpen] = useState(false);
  const isMountedRef = useRef(true);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const allowMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (
        isAllowMenuOpen &&
        allowMenuRef.current &&
        target instanceof Node &&
        !allowMenuRef.current.contains(target)
      ) {
        setIsAllowMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      isMountedRef.current = false;
    };
  }, [isAllowMenuOpen]);

  useEffect(() => {
    // Focus the container so Escape/Cmd+Enter shortcuts still work without
    // auto-focusing the Allow button and accidentally consuming the submit keypress.
    containerRef.current?.focus();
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
        if (isAllowMenuOpen) {
          setIsAllowMenuOpen(false);
          return;
        }
        void handleSkip();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isAllowMenuOpen, isProcessing]);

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

  const handleAlwaysAllow = async () => {
    if (!onAlwaysAllow) {
      return;
    }

    setIsAllowMenuOpen(false);
    setIsProcessing(true);
    try {
      await onAlwaysAllow();
    } finally {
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
  const alwaysAllowLabel = isProcessing ? "Saving..." : "Always Allow";
  const confirmationTitle = isQuestionMode ? "Review this step" : "Run terminal command?";
  const runTitle = isQuestionMode ? "Proceed with this option" : "Execute the command";
  const skipTitle = isQuestionMode ? "Skip this option" : "Skip this command";
  const alwaysAllowTitle = "Save a rule and run this command now";
  const helperText =
    typeof description === "string" && description.trim().length > 0
      ? description.trim()
      : isQuestionMode
        ? "Review this choice before continuing."
        : "Runs this command in your terminal.";
  const queueLabel =
    !isQuestionMode && pendingCount > 1 ? `${pendingCount} confirmations pending` : null;

  return (
    <div
      className={`command-confirmation ${isQuestionMode ? "command-confirmation--question" : "command-confirmation--command"}`.trim()}
      ref={containerRef}
      tabIndex={-1}
      aria-label="Command confirmation"
    >
      <div className="confirmation-header">
        <div className="confirmation-header-main">
          <span className="confirmation-title">{confirmationTitle}</span>
          {queueLabel ? <span className="confirmation-queue-label">{queueLabel}</span> : null}
        </div>
        <div className="confirmation-header-meta">
          <button
            className="confirmation-close"
            type="button"
            onClick={handleSkip}
            disabled={isProcessing}
            title={skipTitle}
            aria-label={skipTitle}
          >
            <Close width={14} height={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="command-to-execute">
        <code>{command}</code>
      </div>

      <div className="confirmation-footer">
        <div className="confirmation-status-row">
          <div className="confirmation-status-copy">
            <span className="confirmation-status-icon" aria-hidden="true">
              <CheckMark width={12} height={12} />
            </span>
            <span className="confirmation-helper-text">{helperText}</span>
          </div>
          <span className="confirmation-info-icon" aria-hidden="true">
            <CircleOutline width={16} height={16} />
            <span className="confirmation-info-icon-letter">i</span>
          </span>
        </div>

        <div className="confirmation-actions">
          <div className="confirmation-allow-group" ref={allowMenuRef}>
            <button
              className="btn-run btn-run--primary"
              onClick={handleApprove}
              disabled={isProcessing}
              title={runTitle}
            >
              <span>{runLabel}</span>
            </button>
            {!isQuestionMode && typeof onAlwaysAllow === "function" ? (
              <>
                <button
                  className="btn-run btn-run--menu"
                  type="button"
                  disabled={isProcessing}
                  aria-haspopup="menu"
                  aria-expanded={isAllowMenuOpen}
                  aria-label="More allow options"
                  title="More allow options"
                  onClick={() => setIsAllowMenuOpen((prev) => !prev)}
                >
                  <ChevronRight
                    className="confirmation-button-icon confirmation-button-icon--chevron"
                    width={12}
                    height={12}
                    aria-hidden="true"
                  />
                </button>
                {isAllowMenuOpen ? (
                  <div className="confirmation-allow-menu" role="menu">
                    <button
                      className="confirmation-allow-menu-item"
                      type="button"
                      role="menuitem"
                      onClick={handleAlwaysAllow}
                      disabled={isProcessing}
                      title={alwaysAllowTitle}
                    >
                      {alwaysAllowLabel}
                    </button>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
          <button
            className="btn-skip"
            onClick={handleSkip}
            disabled={isProcessing}
            title={skipTitle}
          >
            <span>{skipLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default CommandConfirmationMessage;
