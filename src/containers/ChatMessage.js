import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { dracula } from "react-syntax-highlighter/dist/esm/styles/prism";

import Button from "../components/Button";
import Spinner from "../components/Spinner";
import RateLimitMessage from "./RateLimitMessage";

import { Refresh } from "../components/icons";
import { Integrate } from "../components/icons";

import "../styles/ChatMessage.css";

const ChatMessage = ({
  isLoading,
  children,
  isUserSubmitted,
  onSuggestChanges,
  waitingForSuggestedChanges,
  isComplete,
  isLastMessage,
  isBlocked,
  onRegenerateResponse,
  language,
}) => {
  /* Utilities */

  const renderMessage = () => {
    if (isLoading) {
      return <Spinner />;
    }

    return (
      <div className="messageContent markdown-body">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            code({ node, inline, className, children, ...props }) {
              const match = /language-(\w+)/.exec(className || "");
              return !inline && match ? (
                <SyntaxHighlighter
                  style={dracula}
                  language={match[1]}
                  PreTag="div"
                  className="codeBlock"
                  {...props}
                >
                  {String(children).replace(/\n$/, "")}
                </SyntaxHighlighter>
              ) : (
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

  const containsCode = children ? children.includes("```") : false;
  const shouldRenderSuggestChanges =
    !isUserSubmitted && isComplete && containsCode;

  const renderSuggestChangesButton = () => {
    if (shouldRenderSuggestChanges) {
      return (
        <Button
          className="suggestChangesButton"
          onClick={() => onSuggestChanges(children)}
          isLoading={waitingForSuggestedChanges}
          isPrimary
        >
          <div style={{ padding: "4px" }}>
            <Integrate className="svg-color-fill-primary" />
          </div>
          Suggest changes
        </Button>
      );
    }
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

  const renderPaywall = () => {
    if (isBlocked && isComplete) {
      return <RateLimitMessage />;
    }
  };

  /* Lifecycle Methods */

  return (
    <div
      className={`chatMessage ${!isUserSubmitted ? "aiResponse" : ""} ${
        isBlocked ? "blockedMessage" : ""
      }`}
    >
      {renderPaywall()}
      <div className={`messageContainer ${isBlocked ? "blocked" : ""}`}>
        {renderMessage()}
        {shouldRenderSuggestChanges ? (
          <div className="chatMessageOptions">
            {renderSuggestChangesButton()}
            {renderRegenerateButton()}
          </div>
        ) : (
          renderRegenerateButton()
        )}
      </div>
    </div>
  );
};

export default ChatMessage;
