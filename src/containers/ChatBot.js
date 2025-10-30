import React, { useState, useRef, useEffect, useCallback } from "react";

import withAuth from "../auth/withAuth";
import TextField from "./TextField";
import ChatMessage from "./ChatMessage";
import chatgpt from "../api/chatgpt";
import ModelSelector from "../components/ModelSelector";
import ContextPanel from "../components/ContextPanel";

import AIWriter from "../library/AIWriter";

import { Send, AiAgent } from "../components/icons";
import WelcomeBackdrop from "../components/WelcomeBackdrop";

import "../styles/ChatBot.css";

const ChatBot = ({
  auth,
  code,
  clearSuggestedMessages,
  errorMessage,
  shouldUpdateContext,
  setCachedDocumentIds,
  suggestedMessages,
  onSuggestChanges,
  waitingForSuggestedChanges,
  language,
  isExpanded,
}) => {
  const [messages, setMessages] = useState([
    {
      message:
        "I'm an AI assistant that can help debug your code. What seems to be the problem?",
      isUserSubmitted: false,
      isComplete: false,
      isBlocked: false,
      isLoading: false,
    },
  ]);

  const [responseFinished, setResponseFinished] = useState(false);
  const [selectedModel, setSelectedModel] = useState("gpt-3.5-turbo");
  const [filesInContext, setFilesInContext] = useState([
    { name: "server.js", path: "/Users/uka.osim/iris/server.js" },
    {
      name: "ChatBot.js",
      path: "/Users/uka.osim/iris/src/containers/ChatBot.js",
    },
  ]);

  const messagesEnd = useRef(null);

  const scrollToBottom = () => {
    if (messagesEnd.current) {
      messagesEnd.current.scrollIntoView({ behavior: "smooth" });
    }
  };

  const consolidateChatHistory = () => {
    if (messages.length <= 1) {
      return [];
    }

    const chatHistory = messages.slice(1, messages.length).reduce((r, m, i) => {
      const { message } = m;
      if (i % 2) {
        r[r.length - 1].push(message);
      } else {
        r.push([message]);
      }

      return r;
    }, []);

    return chatHistory;
  };

  const onSendMessage = async (
    message,
    isRegeneration = false,
    isSuggested = false
  ) => {
    const { isAuthenticated, user } = auth;
    const cachedDocumentIds = localStorage.getItem("cachedDocumentIds");

    clearSuggestedMessages();

    if (!isAuthenticated) {
      setMessages([
        ...messages,
        { message, isUserSubmitted: true, isComplete: true },
        {
          message: "You must be logged in to use the chatbot.",
          isUserSubmitted: false,
          isComplete: false,
        },
      ]);
    } else if (!isRegeneration) {
      setMessages([
        ...messages,
        { message, isUserSubmitted: true, isComplete: false },
        {
          message: "",
          isUserSubmitted: false,
          isComplete: false,
          isLoading: true,
        },
      ]);
    }

    const payload = [{ role: "user", content: message }];

    const response = await chatgpt(payload, false, selectedModel);

    if (response.status === "success") {
      setMessages([
        ...messages.splice(0, messages.length - 2),
        { message, isUserSubmitted: true, isComplete: false },
        response.data,
      ]);
    }
  };

  const onSendSuggestedMessage = (message) => {
    console.log("on suggested.....");
    onSendMessage(message.prompt, false, true);
  };

  const onRegenerateResponse = () => {
    // NOTE: Only available for the latest response

    const lastQuery = messages[messages.length - 2].message;

    setMessages([
      ...messages.slice(0, messages.length - 1),
      { message: "", isUserSubmitted: false, isLoading: true },
    ]);
    onSendMessage(lastQuery, true);
    setResponseFinished(false);
  };

  const renderChatMessages = useCallback(() => {
    return messages.map((messagePayload, index) => {
      const { isUserSubmitted, message, isComplete, isBlocked, isLoading } =
        messagePayload;

      if (isComplete) {
        return (
          <AIWriter
            delay={100}
            onFinish={() => {
              setMessages((prevMessages) =>
                prevMessages.map((message) => ({
                  ...message,
                  isComplete: false,
                }))
              );
              setResponseFinished(true);
            }}
          >
            <ChatMessage
              key={index}
              isUserSubmitted={isUserSubmitted}
              onSuggestChanges={onSuggestChanges}
              waitingForSuggestedChanges={waitingForSuggestedChanges}
              onRegenerateResponse={onRegenerateResponse}
              isComplete={responseFinished}
              isLastMessage={index == messages.length - 1}
              isBlocked={isBlocked}
              isLoading={isLoading}
              language={language}
            >
              {message}
            </ChatMessage>
          </AIWriter>
        );
      }

      return (
        <ChatMessage
          key={index}
          isUserSubmitted={isUserSubmitted}
          onSuggestChanges={onSuggestChanges}
          waitingForSuggestedChanges={waitingForSuggestedChanges}
          onRegenerateResponse={onRegenerateResponse}
          isComplete={responseFinished}
          isLastMessage={index == messages.length - 1}
          isBlocked={isBlocked}
          isLoading={isLoading}
          language={language}
        >
          {message}
        </ChatMessage>
      );
    });
  });

  const handleRemoveFile = useCallback((index) => {
    setFilesInContext((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleAddFile = useCallback((file) => {
    if (file) {
      // File was dropped or pasted
      setFilesInContext((prev) => [...prev, file]);
    } else {
      // Manual add - open file picker or show placeholder
      const newFile = {
        name: "example.js",
        path: "/path/to/example.js",
      };
      setFilesInContext((prev) => [...prev, newFile]);
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  return (
    <div className={`chatBot ${isExpanded ? "expanded" : "collapsed"}`}>
      <div className="chatbot-header">
        <AiAgent className="chatbot-ai-icon" width={32} height={32} />
        <div className="chatbot-header-text">
          <h3>AI Assistant</h3>
          <p>Agentic coding assistance</p>
        </div>
      </div>

      {messages.length === 1 && !messages[0].isUserSubmitted ? (
        <WelcomeBackdrop />
      ) : (
        <div id="messages">
          {renderChatMessages()}
          <div style={{ float: "left", clear: "both" }} ref={messagesEnd}></div>
        </div>
      )}

      <div className="chatbot-sticky-footer">
        <div className="chatbot-model-selector-container">
          <ModelSelector
            selectedModel={selectedModel}
            onModelChange={setSelectedModel}
          />
        </div>

        <ContextPanel
          filesInContext={filesInContext}
          onRemoveFile={handleRemoveFile}
          onAddFile={handleAddFile}
        />

        <TextField
          onSubmit={onSendMessage}
          onSubmitSuggested={onSendSuggestedMessage}
          suggestedMessages={suggestedMessages}
          placeholder="Ask a question"
          submitLabel={<Send className="svg-color-stroke-primary" />}
        />
      </div>
    </div>
  );
};

export default withAuth(ChatBot);
