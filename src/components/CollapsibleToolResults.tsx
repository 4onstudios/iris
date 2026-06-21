/**
 * CollapsibleToolResults — a collapsible container for tool result blocks,
 * matching the expand/collapse behavior of AgentTimeline's ThinkingRow.
 *
 * When the agent is streaming, the container auto-expands to show live results.
 * When complete, it collapses to a summary line (e.g. "3 actions completed")
 * with a chevron toggle to re-expand.
 *
 * This prevents long lists of tool actions from dominating the chat view,
 * just like thinking steps are contained in a collapsible section.
 */

import React, { useState, useEffect, memo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckMark } from "./icons";

interface CollapsibleToolResultsProps {
  /** Summary label when collapsed (e.g. "3 actions completed") */
  summary: string;
  /** Whether the agent is currently streaming — auto-expands while true */
  isActive?: boolean;
  /** Tool result content to render inside the collapsible body */
  children: React.ReactNode;
  /** Icon to show in the header (defaults to checkmark when done) */
  icon?: React.ReactNode;
  /** Optional badge text (e.g. file count) */
  badge?: string;
}

function CollapsibleToolResultsImpl({
  summary,
  isActive = false,
  children,
  icon,
  badge,
}: CollapsibleToolResultsProps) {
  const [open, setOpen] = useState(isActive);

  // VS Code-like behavior: expand while active (streaming), collapse when done.
  useEffect(() => {
    setOpen(isActive);
  }, [isActive]);

  return (
    <div className={`ctr-root ${isActive ? "ctr-root--active" : "ctr-root--done"}`}>
      <div className="ctr-rail">
        <div className={`ctr-node ${isActive ? "ctr-node--running" : "ctr-node--done"}`}>
          {isActive ? (
            <motion.span
              className="ctr-spinner"
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 1.1, ease: "linear" }}
            />
          ) : icon ? (
            icon
          ) : (
            <CheckMark width={9} height={9} />
          )}
        </div>
        <motion.div
          className="ctr-connector"
          initial={{ scaleY: 0, originY: 0 }}
          animate={{ scaleY: open ? 1 : 0 }}
          transition={{ duration: 0.22, ease: "easeOut" }}
        />
      </div>

      <div className="ctr-content">
        <button
          type="button"
          className="ctr-toggle"
          onClick={() => setOpen((p) => !p)}
          aria-expanded={open}
        >
          <span className="ctr-summary">{summary}</span>
          {badge && <span className="ctr-badge">{badge}</span>}
          <span className={`ctr-chevron${open ? " ctr-chevron--open" : ""}`}>›</span>
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              className="ctr-body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
            >
              {children}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

export const CollapsibleToolResults = memo(CollapsibleToolResultsImpl);
