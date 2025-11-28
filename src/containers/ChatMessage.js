// import React from "react";
// import ReactMarkdown from "react-markdown";
// import remarkGfm from "remark-gfm";
// import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
// import { dracula } from "react-syntax-highlighter/dist/esm/styles/prism";

// import Button from "../components/Button";
// import Spinner from "../components/Spinner";
// import RateLimitMessage from "./RateLimitMessage";

// import { Refresh } from "../components/icons";
// import { Integrate } from "../components/icons";

// import "../styles/ChatMessage.css";

// const ChatMessage = ({
//   isLoading,
//   children,
//   isUserSubmitted,
//   isComplete,
//   isLastMessage,
//   onRegenerateResponse,
// }) => {
//   /* Utilities */

//   const renderMessage = () => {
//     if (isLoading) {
//       return <Spinner />;
//     }

//     return (
//       <div className="messageContent markdown-body">
//         <ReactMarkdown
//           remarkPlugins={[remarkGfm]}
//           components={{
//             code({ node, inline, className, children, ...props }) {
//               const match = /language-(\w+)/.exec(className || "");
//               return !inline && match ? (
//                 <SyntaxHighlighter
//                   style={dracula}
//                   language={match[1]}
//                   PreTag="div"
//                   className="codeBlock"
//                   {...props}
//                 >
//                   {String(children).replace(/\n$/, "")}
//                 </SyntaxHighlighter>
//               ) : (
//                 <code className={className} {...props}>
//                   {children}
//                 </code>
//               );
//             },
//           }}
//         >
//           {children}
//         </ReactMarkdown>
//       </div>
//     );
//   };

//   const renderRegenerateButton = () => {
//     if (!isUserSubmitted && isComplete && isLastMessage) {
//       return (
//         <div id="regenerateResponse" onClick={onRegenerateResponse}>
//           <Refresh className="svg-color-fill-primary" />
//         </div>
//       );
//     }
//   };

//   /* Lifecycle Methods */

//   return (
//     <div className={`chatMessage ${!isUserSubmitted ? "aiResponse" : ""}`}>
//       <div className="messageContainer">
//         {renderMessage()}
//         {renderRegenerateButton()}
//       </div>
//     </div>
//   );
// };

// export default ChatMessage;

import React, { useState } from "react";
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

// Code block wrapper with copy button
const CodeBlock = ({ language, value }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy:", err);
    }
  };

  return (
    <div className="code-block-wrapper">
      <div className="code-block-header">
        <span className="code-language">{language || "text"}</span>
        <button
          className="code-copy-button"
          onClick={handleCopy}
          title="Copy code"
        >
          {copied ? (
            <>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
              <span>Copied!</span>
            </>
          ) : (
            <>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
              </svg>
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <SyntaxHighlighter
        style={dracula}
        language={language || "text"}
        PreTag="div"
        className="codeBlock"
      >
        {value}
      </SyntaxHighlighter>
    </div>
  );
};

const ChatMessage = ({
  isLoading,
  children,
  isUserSubmitted,
  isComplete,
  isLastMessage,
  onRegenerateResponse,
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
              const codeValue = String(children).replace(/\n$/, "");

              return !inline && match ? (
                <CodeBlock language={match[1]} value={codeValue} />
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

  const renderRegenerateButton = () => {
    if (!isUserSubmitted && isComplete && isLastMessage) {
      return (
        <div id="regenerateResponse" onClick={onRegenerateResponse}>
          <Refresh className="svg-color-fill-primary" />
        </div>
      );
    }
  };

  /* Lifecycle Methods */

  return (
    <div className={`chatMessage ${!isUserSubmitted ? "aiResponse" : ""}`}>
      <div className="messageContainer">
        {renderMessage()}
        {renderRegenerateButton()}
      </div>
    </div>
  );
};

export default ChatMessage;