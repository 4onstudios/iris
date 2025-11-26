import React, { useState, useRef, useEffect, useCallback } from "react";

import withAuth from "../auth/withAuth";
import TextField from "./TextField";
import ChatMessage from "./ChatMessage";
import axios from "axios";
import ModelSelector from "../components/ModelSelector";
import ContextPanel from "../components/ContextPanel";
import Button from "../components/Button";
import { useWorkspace } from "../contexts/WorkspaceContext";

import { Send, AiAgent } from "../components/icons";
import WelcomeBackdrop from "../components/WelcomeBackdrop";

import "../styles/ChatBot.css";

const ChatBot = ({ auth, isExpanded }) => {
  const { workspaceRoot, workspaceName } = useWorkspace();
  const [messages, setMessages] = useState([
    {
      message:
        "I'm an AI coding agent with access to file system tools. I can read, write, search files, and execute commands. How can I help you?",
      isUserSubmitted: false,
      isComplete: false,
      isLoading: false,
    },
  ]);

  const [responseFinished, setResponseFinished] = useState(false);
  const [selectedModel, setSelectedModel] = useState("gpt-4o");
  const [filesInContext, setFilesInContext] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const abortControllerRef = useRef(null);
  const messagesEnd = useRef(null);

  const scrollToBottom = () => {
    if (messagesEnd.current) {
      messagesEnd.current.scrollIntoView({ behavior: "smooth" });
    }
  };

  const onSendMessage = async (message, isRegeneration = false) => {
    const { isAuthenticated } = auth;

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
      return;
    }

    // Add user message and loading indicator
    const newMessages = isRegeneration
      ? [
          ...messages.slice(0, messages.length - 1),
          {
            message: "",
            isUserSubmitted: false,
            isComplete: false,
            isLoading: true,
          },
        ]
      : [
          ...messages,
          { message, isUserSubmitted: true, isComplete: false },
          {
            message: "",
            isUserSubmitted: false,
            isComplete: false,
            isLoading: true,
          },
        ];

    setMessages(newMessages);
    setIsGenerating(true);
    setResponseFinished(false);

    // Create abort controller for this request
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      // Use the workspace root directory where the server is running
      const workspaceRootPath = workspaceRoot || "/Users/uka.osim/iris";

      // For web workspaces, read file contents from handles
      const filesWithContent = [];
      if (workspaceRoot && workspaceRoot.startsWith("/workspace/")) {
        // Web workspace - read files from handles
        for (const file of filesInContext) {
          if (file.handle && typeof file.handle.getFile === "function") {
            try {
              const fileObj = await file.handle.getFile();
              const content = await fileObj.text();
              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: content,
              });
            } catch (err) {
              console.error(`Failed to read file ${file.name}:`, err);
              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: null,
                error: err.message,
              });
            }
          }
        }
      }

      const response = await axios.post(
        "/api/agent/chat",
        {
          message,
          modelId: selectedModel,
          filesInContext:
            filesWithContent.length > 0 ? filesWithContent : filesInContext,
          workspaceRoot: workspaceRootPath,
        },
        {
          signal: abortController.signal,
        }
      );

      if (response.data.success) {
        let responseText = response.data.response;

        // Add tool calls if any
        if (response.data.toolCalls && response.data.toolCalls.length > 0) {
          responseText += "\n\n---\n\n**Tools Used:**\n";
          response.data.toolCalls.forEach((call) => {
            responseText += `\n- **${call.name}**`;
            if (call.args && Object.keys(call.args).length > 0) {
              responseText += `\n  \`\`\`json\n${JSON.stringify(
                call.args,
                null,
                2
              )}\n\`\`\``;
            }
          });
        }

        setMessages([
          ...newMessages.slice(0, newMessages.length - 1),
          {
            message: responseText,
            isUserSubmitted: false,
            isComplete: true,
            isLoading: false,
          },
        ]);
      }
    } catch (error) {
      if (axios.isCancel(error) || error.name === "CanceledError") {
        // Request was cancelled
        setMessages([
          ...newMessages.slice(0, newMessages.length - 1),
          {
            message: "_Response cancelled by user._",
            isUserSubmitted: false,
            isComplete: true,
            isLoading: false,
          },
        ]);
      } else {
        console.error("Agent error:", error);
        setMessages([
          ...newMessages.slice(0, newMessages.length - 1),
          {
            message: `Error: ${
              error.response?.data?.error ||
              error.message ||
              "Failed to generate response"
            }`,
            isUserSubmitted: false,
            isComplete: true,
            isLoading: false,
          },
        ]);
      }
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  const onStopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const onRegenerateResponse = () => {
    const lastQuery = messages[messages.length - 2].message;
    onSendMessage(lastQuery, true);
  };

  const renderChatMessages = useCallback(() => {
    return messages.map((messagePayload, index) => {
      const { isUserSubmitted, message, isComplete, isLoading } =
        messagePayload;

      return (
        <ChatMessage
          key={index}
          isUserSubmitted={isUserSubmitted}
          onRegenerateResponse={onRegenerateResponse}
          isComplete={isComplete}
          isLastMessage={index === messages.length - 1}
          isLoading={isLoading}
        >
          {message}
        </ChatMessage>
      );
    });
  }, [messages]);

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
        {isGenerating && (
          <div className="chatbot-stop-container">
            <Button onClick={onStopGeneration} className="chatbot-stop-button">
              Stop Generating
            </Button>
          </div>
        )}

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
          placeholder="Ask me to help with your code..."
          submitLabel={<Send className="svg-color-stroke-primary" />}
          disabled={isGenerating}
        />
      </div>
    </div>
  );
};

export default withAuth(ChatBot);
