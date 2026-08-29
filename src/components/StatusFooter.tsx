import React from "react";

import { PullRequest } from "./icons";
import type { BlameInfo } from "../library/gitBlame";

const formatBlameRelativeTime = (timestampSeconds: number): string => {
  if (!timestampSeconds) {
    return "";
  }

  const seconds = Math.floor(Date.now() / 1000 - timestampSeconds);
  const minute = 60;
  const hour = minute * 60;
  const day = hour * 24;
  const week = day * 7;
  const month = day * 30;
  const year = day * 365;

  if (seconds < minute) {
    return "now";
  }
  if (seconds < hour) {
    const value = Math.floor(seconds / minute);
    return `${value} min${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < day) {
    const value = Math.floor(seconds / hour);
    return `${value} hr${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < week) {
    const value = Math.floor(seconds / day);
    return `${value} day${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < month) {
    const value = Math.floor(seconds / week);
    return `${value} wk${value === 1 ? "" : "s"} ago`;
  }
  if (seconds < year) {
    const value = Math.floor(seconds / month);
    return `${value} mo${value === 1 ? "" : "s"} ago`;
  }
  const value = Math.floor(seconds / year);
  return `${value} yr${value === 1 ? "" : "s"} ago`;
};

type StatusFooterProps = {
  gitBranch: string | null;
  editorCursorPosition: { line: number; col: number };
  editorGitBlame: BlameInfo | null;
  editorSelectionInfo: { chars: number; lines: number };
  lspStatus: "off" | "loading" | "ready" | "error";
  lspStatusMessage: string;
  lspLanguage: string;
  editorTotalLines: number;
  editorOvertypeMode: boolean;
  editorWordWrap: "on" | "off";
  editorRenderWhitespace: "none" | "selection" | "all";
  editorFormatOnSave: boolean;
  editorAutoSave: boolean;
  editorShowLanguageDropdown: boolean;
  languageLabel: string;
  editorShowRuler: boolean;
  editorInsertSpaces: boolean;
  editorTabSize: number;
  onToggleOvertypeMode: () => void;
  onToggleWordWrap: () => void;
  onCycleRenderWhitespace: () => void;
  onToggleFormatOnSave: () => void;
  onToggleAutoSave: () => void;
  onToggleLanguageDropdown: () => void;
  onToggleRuler: () => void;
  onToggleTabSizeDropdown: () => void;
};

const StatusFooter = ({
  gitBranch,
  editorCursorPosition,
  editorGitBlame,
  editorSelectionInfo,
  lspStatus,
  lspStatusMessage,
  lspLanguage,
  editorTotalLines,
  editorOvertypeMode,
  editorWordWrap,
  editorRenderWhitespace,
  editorFormatOnSave,
  editorAutoSave,
  editorShowLanguageDropdown,
  languageLabel,
  editorShowRuler,
  editorInsertSpaces,
  editorTabSize,
  onToggleOvertypeMode,
  onToggleWordWrap,
  onCycleRenderWhitespace,
  onToggleFormatOnSave,
  onToggleAutoSave,
  onToggleLanguageDropdown,
  onToggleRuler,
  onToggleTabSizeDropdown,
}: StatusFooterProps) => {
  return (
    <div className="app-footer-bar">
      <div className="footer-section footer-section-left">
        {gitBranch && (
          <span className="footer-item footer-git-branch" title={`Git branch: ${gitBranch}`}>
            <PullRequest
              className="footer-git-branch-icon"
              width="1em"
              height="1em"
              aria-hidden="true"
            />
            <span className="footer-git-branch-text">{gitBranch}</span>
          </span>
        )}
        {editorGitBlame && (
          <span
            className="footer-item footer-git-blame"
            title={
              editorGitBlame.isUncommitted
                ? "Uncommitted changes"
                : `${editorGitBlame.author}, ${formatBlameRelativeTime(editorGitBlame.timestamp)}\n${editorGitBlame.summary}`
            }
          >
            {editorGitBlame.isUncommitted
              ? "Uncommitted changes"
              : `${editorGitBlame.author} (${formatBlameRelativeTime(editorGitBlame.timestamp)})`}
          </span>
        )}
        <span className="footer-item">
          Ln {editorCursorPosition.line}, Col {editorCursorPosition.col}
        </span>
        {editorSelectionInfo.chars > 0 && (
          <span className="footer-item">
            ({editorSelectionInfo.chars}{" "}
            {editorSelectionInfo.chars === 1 ? "char" : "chars"},{" "}
            {editorSelectionInfo.lines}{" "}
            {editorSelectionInfo.lines === 1 ? "line" : "lines"} selected)
          </span>
        )}
      </div>
      <div className="footer-section footer-section-right">
        <span
          className={[
            "footer-item",
            "lsp-footer-item",
            `lsp-footer-status-${lspStatus}`,
          ].join(" ")}
          title={lspStatusMessage || "LSP status"}
        >
          {lspLanguage ? `LSP ${lspLanguage}` : "LSP"}: {lspStatus === "loading"
            ? "Starting"
            : lspStatus === "ready"
              ? "Ready"
              : lspStatus === "error"
                ? "Error"
                : "Off"}
        </span>
        <span className="footer-item">
          {editorTotalLines} {editorTotalLines === 1 ? "line" : "lines"}
        </span>

        <span className="footer-divider" aria-hidden="true" />

        <span
          className={[
            "footer-item",
            "footer-item-interactive",
            editorOvertypeMode && "footer-item-active",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={onToggleOvertypeMode}
          title={
            editorOvertypeMode
              ? "Overtype Mode — click for Insert"
              : "Insert Mode — click for Overtype"
          }
        >
          {editorOvertypeMode ? "OVR" : "INS"}
        </span>
        <span
          className={[
            "footer-item",
            "footer-item-interactive",
            editorWordWrap === "off" && "footer-item-dimmed",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={onToggleWordWrap}
          title={
            editorWordWrap === "on"
              ? "Word Wrap On (Alt+Z) — click to disable"
              : "Word Wrap Off (Alt+Z) — click to enable"
          }
        >
          Wrap
        </span>
        <span
          className={[
            "footer-item",
            "footer-item-interactive",
            editorRenderWhitespace !== "none" && "footer-item-active",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={onCycleRenderWhitespace}
          title={`Render Whitespace: ${editorRenderWhitespace} — click to cycle`}
        >
          {editorRenderWhitespace === "none"
            ? "WS Off"
            : editorRenderWhitespace === "selection"
              ? "WS Sel"
              : "WS All"}
        </span>

        <span className="footer-divider" aria-hidden="true" />

        <span
          className={[
            "footer-item",
            "footer-item-interactive",
            editorFormatOnSave && "footer-item-active",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={onToggleFormatOnSave}
          title={
            editorFormatOnSave
              ? "Format on Save: On — click to disable"
              : "Format on Save: Off — click to enable"
          }
        >
          Format
        </span>
        <span
          className={[
            "footer-item",
            "footer-item-interactive",
            editorAutoSave && "footer-item-active",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={onToggleAutoSave}
          title={
            editorAutoSave
              ? "Auto Save: On — click to disable"
              : "Auto Save: Off — click to enable"
          }
        >
          Auto Save
        </span>

        <span className="footer-divider" aria-hidden="true" />

        <span
          className="footer-item footer-item-interactive language-selector"
          onClick={onToggleLanguageDropdown}
          aria-expanded={editorShowLanguageDropdown}
        >
          {languageLabel}
        </span>
        <span
          className="footer-item footer-item-interactive ruler-toggle"
          onClick={onToggleRuler}
          title={editorShowRuler ? "Hide Ruler" : "Show Ruler at Column 80"}
        >
          {editorShowRuler ? "Ruler: 80" : "Ruler: Off"}
        </span>
        <span
          className="footer-item footer-item-interactive footer-item-indent"
          onClick={onToggleTabSizeDropdown}
          title="Click to change indentation"
        >
          {editorInsertSpaces ? "Spaces" : "Tab"}: {editorTabSize}
        </span>
        <span className="footer-item footer-item-encoding">UTF-8</span>
      </div>
    </div>
  );
};

export default StatusFooter;
