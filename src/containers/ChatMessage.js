import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { dracula } from "react-syntax-highlighter/dist/esm/styles/prism";
import Spinner from "../components/Spinner";
import DiffSummary, { DiffSummaryGroup } from "../components/DiffSummary";
import RegexSearchResults from "../components/RegexSearchResults";
import { ToolStatusGroup } from "../components/ToolStatus";
import { eventBus, Events } from "../library/eventBus";

import { Refresh } from "../components/icons";

import "../styles/ChatMessage.css";

const ChatMessage = ({
  isLoading,
  children,
  isUserSubmitted,
  isComplete,
  isLastMessage,
  onRegenerateResponse,
  toolResults,
  onContinueAction,
}) => {
  /* Utilities */

  const renderMessage = () => {
    if (isLoading) {
      return (
        <div className="thinking-indicator">
          <span className="thinking-text">Thinking</span>
          <span className="thinking-dots">
            <span className="dot">.</span>
            <span className="dot">.</span>
            <span className="dot">.</span>
          </span>
        </div>
      );
    }

    return (
      <div className="messageContent markdown-body">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            code({ node, inline, className, children, ...props }) {
              const match = /language-(\w+)/.exec(className || "");
              const codeString = String(children).replace(/\n$/, "");

              if (!inline && match) {
                return (
                  <div className="code-block-container">
                    <div className="code-block-header">
                      <span className="code-language">{match[1]}</span>
                      <button
                        className="copy-code-btn"
                        onClick={(event) => {
                          navigator.clipboard.writeText(codeString);
                          // Show brief feedback
                          const btn = event.currentTarget;
                          const originalText = btn.textContent;
                          btn.textContent = "Copied!";
                          setTimeout(() => {
                            btn.textContent = originalText;
                          }, 1000);
                        }}
                        title="Copy code"
                      >
                        Copy
                      </button>
                    </div>
                    <SyntaxHighlighter
                      style={dracula}
                      language={match[1]}
                      PreTag="div"
                      className="codeBlock"
                      {...props}
                    >
                      {codeString}
                    </SyntaxHighlighter>
                  </div>
                );
              }

              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            },
          }}
        >
          {children}
        </ReactMarkdown>
      </div>
    );
  };

  const renderRegenerateButton = () => {
    if (!isUserSubmitted && isComplete && isLastMessage) {
      return (
        <div id="regenerateResponse" onClick={onRegenerateResponse}>
          <Refresh className="svg-color-fill-primary" />
        </div>
      );
    }
  };

  const renderToolStatus = () => {
    if (!toolResults || toolResults.length === 0) return null;

    // Filter out tools that have completed and have results to show (diff, regex, etc.)
    // Only show status for in-progress tools or completed simple tools
    const toolsToShow = toolResults.filter((toolResult) => {
      const result = toolResult.result;
      const name = toolResult.name || toolResult.tool;

      // Don't show status for tools that have rich UI components
      if (name === "regexSearch" && result?.success && result.results) {
        return false; // Will be shown by renderToolResults
      }
      if (name === "editFile" && result?.success && result.diff) {
        return false; // Will be shown by renderToolResults
      }
      if (result?.files && Array.isArray(result.files)) {
        return false; // Will be shown by renderToolResults
      }

      return true; // Show status for this tool
    });

    if (toolsToShow.length === 0) return null;

    // Show executing tools with status indicators
    const executingTools = toolsToShow.map((toolResult) => ({
      name: toolResult.name || toolResult.tool,
      args: toolResult.args,
      isExecuting: !toolResult.result || isLoading,
      result: toolResult.result,
    }));

    return <ToolStatusGroup tools={executingTools} />;
  };

  const renderToolResults = () => {
    if (!toolResults || toolResults.length === 0) return null;

    return toolResults.map((toolResult, index) => {
      const result = toolResult.result;

      // Check for regex search results
      if (
        toolResult.name === "regexSearch" &&
        result?.success &&
        result.results
      ) {
        return (
          <RegexSearchResults
            key={index}
            results={result.results}
            description={result.description}
            pattern={result.pattern}
            suggestedActions={result.suggestedActions}
            onContinue={(action) => {
              if (onContinueAction) {
                onContinueAction(`Continue with: ${action}`, result);
              }
            }}
            onSkip={() => {
              if (onContinueAction) {
                onContinueAction("Skip this suggestion", result);
              }
            }}
          />
        );
      }

      // Check for file edit results with diff information
      if (toolResult.name === "editFile" && result?.success && result.diff) {
        const linesAdded = (result.diff.match(/^\+/gm) || []).length;
        const linesRemoved = (result.diff.match(/^-/gm) || []).length;

        return (
          <DiffSummary
            key={index}
            linesAdded={linesAdded}
            linesRemoved={linesRemoved}
            filePath={toolResult.args?.filePath || "unknown"}
            diffContent={result.diff}
            onAccept={(diff) => {
              if (onContinueAction) {
                onContinueAction("Accept changes", diff);
              }
            }}
            onReject={(diff) => {
              if (onContinueAction) {
                onContinueAction("Revert changes", diff);
              }
            }}
            onOpenDiffTab={(diffData) => {
              eventBus.emit(Events.OPEN_DIFF_TAB, diffData);
            }}
          />
        );
      }

      // Check for multiple file edits
      if (result?.files && Array.isArray(result.files)) {
        const diffs = result.files.map((file) => ({
          linesAdded: file.linesAdded || 0,
          linesRemoved: file.linesRemoved || 0,
          filePath: file.path,
          diffContent: file.diff,
          onAccept: (diff) => {
            if (onContinueAction) {
              onContinueAction("Accept changes", diff);
            }
          },
          onReject: (diff) => {
            if (onContinueAction) {
              onContinueAction("Revert changes", diff);
            }
          },
          onOpenDiffTab: (diffData) => {
            eventBus.emit(Events.OPEN_DIFF_TAB, diffData);
          },
        }));

        return (
          <DiffSummaryGroup
            key={index}
            diffs={diffs}
            onAcceptAll={(diffs) => {
              if (onContinueAction) {
                onContinueAction("Accept all changes", diffs);
              }
            }}
            onRejectAll={(diffs) => {
              if (onContinueAction) {
                onContinueAction("Revert all changes", diffs);
              }
            }}
          />
        );
      }

      return null;
    });
  };

  /* Lifecycle Methods */

  return (
    <div className={`chatMessage ${!isUserSubmitted ? "aiResponse" : ""}`}>
      <div className="messageContainer">
        {renderMessage()}
        {renderToolStatus()}
        {renderToolResults()}
        {renderRegenerateButton()}
      </div>
    </div>
  );
};

export default ChatMessage;
