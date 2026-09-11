import React, { useState, useRef, useEffect, useCallback, useId } from "react";
import { createPortal } from "react-dom";
import CheckMark from "./icons/CheckMark";
import type { AgentDescriptor } from "../agent/acpAgentConfig";
import "../styles/AgentSelector.css";

type AgentSelectorProps = {
  selectedAgentId: string;
  onAgentChange: (agentId: string) => void;
  agents: AgentDescriptor[];
  disabled?: boolean;
  isGenerating?: boolean;
  compact?: boolean;
  className?: string;
};

export const AgentGlyph = ({
  className = "",
  width = 14,
  height = 14,
}: {
  className?: string;
  width?: number | string;
  height?: number | string;
}) => (
  <svg
    className={className}
    width={width}
    height={height}
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      d="M5.5 3.5L2.2 8L5.5 12.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M10.5 3.5L13.8 8L10.5 12.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M9.2 3.8L6.8 12.2"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

const AgentSelector: React.FC<AgentSelectorProps> = ({
  selectedAgentId,
  onAgentChange,
  agents,
  disabled = false,
  isGenerating = false,
  compact = true,
  className = "",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [dropdownPosition, setDropdownPosition] = useState<{
    left: number;
    bottom: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const selectorId = useId();
  const dropdownId = `${selectorId}-dropdown`;
  const shouldRenderDropdownInPortal = process.env.NODE_ENV !== "test";

  const currentAgent =
    agents.find((a) => a.id === selectedAgentId) || agents[0] || {
      id: "iris",
      name: "Iris",
      command: "iris-agent",
    };

  const updateDropdownPosition = useCallback(() => {
    const trigger = buttonRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 12;
    const preferredWidth = 240;
    const maxAllowedWidth = Math.max(180, window.innerWidth - viewportPadding * 2);
    const width = Math.min(preferredWidth, maxAllowedWidth);
    const left = Math.max(
      viewportPadding,
      Math.min(rect.left, window.innerWidth - width - viewportPadding),
    );
    const bottom = Math.max(viewportPadding, window.innerHeight - rect.top + 8);
    const maxHeight = Math.max(160, Math.min(300, rect.top - viewportPadding));

    setDropdownPosition({ left, bottom, width, maxHeight });
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target;
      if (
        containerRef.current &&
        target instanceof Node &&
        !containerRef.current.contains(target) &&
        (!panelRef.current || !panelRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (isOpen) {
      updateDropdownPosition();
    }
  }, [isOpen, updateDropdownPosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handleViewportUpdate = () => updateDropdownPosition();
    window.addEventListener("resize", handleViewportUpdate);
    window.addEventListener("scroll", handleViewportUpdate, true);
    return () => {
      window.removeEventListener("resize", handleViewportUpdate);
      window.removeEventListener("scroll", handleViewportUpdate, true);
    };
  }, [isOpen, updateDropdownPosition]);

  const handleToggle = () => {
    if (disabled) return;
    setIsOpen((prev) => !prev);
  };

  const handleSelect = (agentId: string) => {
    onAgentChange(agentId);
    setIsOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setIsOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={`agent-selector ${compact ? "compact" : ""} ${isOpen ? "open" : ""} ${className}`.trim()}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={buttonRef}
        type="button"
        className="agent-selector-button"
        onClick={handleToggle}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? dropdownId : undefined}
        title={disabled ? (isGenerating ? "Session active…" : "Agent selection disabled") : `Select ACP agent (Current: ${currentAgent.name})`}
        aria-label={`Select ACP agent, currently ${currentAgent.name}`}
      >
        <span
          className={`agent-selector-icon-badge ${
            isGenerating ? "generating" : ""
          }`.trim()}
        >
          <AgentGlyph width={13} height={13} />
        </span>
        <span className="agent-selector-name">{currentAgent.name}</span>
        <svg
          className={`agent-selector-chevron ${isOpen ? "open" : ""}`}
          width="10"
          height="10"
          viewBox="0 0 16 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M4 6L8 10L12 6"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {isOpen && dropdownPosition ? (
        (() => {
          const dropdown = (
            <div
              ref={panelRef}
              id={dropdownId}
              role="listbox"
              aria-label="Available ACP agents"
              className={`agent-selector-dropdown ${
                shouldRenderDropdownInPortal ? "agent-selector-dropdown--portal" : ""
              }`.trim()}
              style={{
                left: `${dropdownPosition.left}px`,
                bottom: `${dropdownPosition.bottom}px`,
                width: `${dropdownPosition.width}px`,
                maxHeight: `${dropdownPosition.maxHeight}px`,
              }}
            >
              <div className="agent-selector-dropdown-header">Agents (ACP)</div>
              <div className="agent-selector-dropdown-list">
                {agents.map((agent) => {
                  const isSelected = agent.id === selectedAgentId;
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`agent-selector-option ${isSelected ? "selected" : ""}`.trim()}
                      onClick={() => handleSelect(agent.id)}
                    >
                      <div className="agent-selector-option-left">
                        <span className="agent-selector-option-icon">
                          <AgentGlyph width={13} height={13} />
                        </span>
                        <span className="agent-selector-option-name">{agent.name}</span>
                      </div>
                      <div className="agent-selector-option-right" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span className="agent-selector-option-badge">{agent.command}</span>
                        {isSelected ? (
                          <span className="agent-selector-option-check">
                            <CheckMark width={13} height={13} />
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );

          if (shouldRenderDropdownInPortal && typeof document !== "undefined") {
            return createPortal(dropdown, document.body);
          }
          return dropdown;
        })()
      ) : null}
    </div>
  );
};

export default AgentSelector;
