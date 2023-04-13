import React, { Fragment } from "react";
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

    const messageContent = children
      ? children.split("```").map((text, index) => {
          // TODO: Remove trailing newlines
          // TODO: Language is hardcoded as Python right now –– pass it in from parent component

          if (index % 2) {
            // Code block
            return (
              <SyntaxHighlighter
                key={index}
                className="codeBlock"
                language={language.value}
                style={dracula}
              >
                {text.trim()}
              </SyntaxHighlighter>
            );
          }

          return text.split("`").map((otherText, otherIndex) => {
            if (otherIndex % 2) {
              // In-line code
              return <b key={otherIndex}>{`\`${otherText}\``}</b>;
            }

            return (
              <pre className="regularText" key={otherIndex}>
                {otherText.split("\n").map((line, fragmentIndex) => (
                  <Fragment key={fragmentIndex}>
                    {line}
                    <br />
                  </Fragment>
                ))}
              </pre>
            );
          });
        })
      : "";

    return <div className="messageContent">{messageContent}</div>;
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
