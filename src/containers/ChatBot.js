import React, { useState, useRef, useEffect, useCallback, useContext } from "react";
import withAuth from "../auth/withAuth";
import TextField from "./TextField";
import ChatMessage from "./ChatMessage";
import ModelSelector from "../components/ModelSelector";
import ContextPanel from "../components/ContextPanel";
import Button from "../components/Button";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { FileContext } from "../routes/App";
import { Send, AiAgent } from "../components/icons";
import WelcomeBackdrop from "../components/WelcomeBackdrop";
import { sendMessageToAgent } from "../library/helpers";
import "../styles/ChatBot.css";

const ChatBot = ({ auth, isExpanded }) => {
  const { workspaceRoot, workspaceName } = useWorkspace();
  const { openTabs } = useContext(FileContext);

  const [messages, setMessages] = useState([
    {
      message:
        "I'm an AI coding agent with access to file system tools. I can read, write, search files, and execute commands. How can I help you?",
      isUserSubmitted: false,
      isComplete: false,
      isLoading: false,
    },
  ]);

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

    // Check if workspace is available
    if (!workspaceRoot) {
      setMessages([
        ...messages,
        { message, isUserSubmitted: true, isComplete: true },
        {
          message: "⚠️ **No workspace detected!**\n\nPlease open a project folder first:\n1. Click 'File' → 'Open Folder'\n2. Select your project directory\n3. Try your query again",
          isUserSubmitted: false,
          isComplete: true,
        },
      ]);
      return;
    }

    const newMessages = isRegeneration
      ? [
        ...messages.slice(0, messages.length - 1),
        { message: "", isUserSubmitted: false, isComplete: false, isLoading: true },
      ]
      : [
        ...messages,
        { message, isUserSubmitted: true, isComplete: false },
        { message: "", isUserSubmitted: false, isComplete: false, isLoading: true },
      ];

    setMessages(newMessages);
    setIsGenerating(true);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      console.log('\n═══════════════════════════════════════════════════');
      console.log('📤 [ChatBot] Sending Message to Backend');
      console.log('═══════════════════════════════════════════════════');
      console.log('💬 Message:', message.substring(0, 100) + '...');
      console.log('📂 Workspace Root:', workspaceRoot);
      console.log('📁 Workspace Name:', workspaceName);
      console.log('📄 Open Tabs:', openTabs?.length || 0);
      console.log('📌 Manual Files:', filesInContext.length);
      console.log('🧠 Model:', selectedModel);
      console.log('═══════════════════════════════════════════════════\n');

      // Combine open tabs and manually added files
      const allFiles = [
        ...(openTabs || []),
        ...filesInContext
      ];

      // Remove duplicates by path
      const uniqueFiles = Array.from(
        new Map(allFiles.map(f => [f.path, f])).values()
      );

      console.log('📊 Total unique files to send:', uniqueFiles.length);
      uniqueFiles.forEach((file, i) => {
        console.log(`  ${i + 1}. ${file.name} (${file.path})`);
      });

      const result = await sendMessageToAgent({
        message,
        openTabs: uniqueFiles,
        workspaceRoot: workspaceRoot, // This is the USER'S project path
        modelId: selectedModel,
        signal: abortController.signal,
      });

      console.log('\n✅ [ChatBot] Received Response from Backend');
      console.log('Response length:', result.response?.length || 0);
      console.log('Tool calls:', result.toolCalls?.length || 0);

      if (!result.success) {
        throw new Error(result.error || 'Failed to generate response');
      }

      let responseText = result.response;

      // Add tool calls information
      if (result.toolCalls && result.toolCalls.length > 0) {
        responseText += "\n\n---\n\n**🔧 Tools Used:**\n";
        result.toolCalls.forEach((call) => {
          responseText += `\n• **${call.name}**`;
          if (call.args && Object.keys(call.args).length > 0) {
            const argsStr = JSON.stringify(call.args, null, 2);
            if (argsStr.length < 300) {
              responseText += `\n  \`\`\`json\n${argsStr}\n\`\`\``;
            }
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
    } catch (error) {
      console.error('\n❌ [ChatBot] Error:', error);

      if (error.message === 'Request cancelled') {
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
        setMessages([
          ...newMessages.slice(0, newMessages.length - 1),
          {
            message: `❌ **Error:** ${error.message || "Failed to generate response"}\n\n**Troubleshooting:**\n1. Check if your workspace folder is accessible\n2. Ensure you have an internet connection\n3. Try a simpler query first`,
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
      console.log('⏹️ Stopping generation...');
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
      const { isUserSubmitted, message, isComplete, isLoading } = messagePayload;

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
      setFilesInContext((prev) => {
        const exists = prev.some(f => f.path === file.path);
        if (exists) return prev;
        return [...prev, file];
      });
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
          <p>{workspaceName || 'No workspace'}</p>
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
              ⏹ Stop Generating
            </Button>
          </div>
        )}

        {/* Workspace indicator */}
        {workspaceRoot && (
          <div style={{
            padding: '8px 12px',
            background: 'rgba(0, 200, 100, 0.1)',
            borderRadius: '6px',
            marginBottom: '10px',
            fontSize: '12px',
            color: '#555',
            border: '1px solid rgba(0, 200, 100, 0.2)',
          }}>
            <div style={{ fontWeight: '600', marginBottom: '4px' }}>
              📂 {workspaceName || 'Workspace'}
            </div>
            <div style={{ fontSize: '11px', color: '#888' }}>
              {(openTabs?.length || 0) + filesInContext.length} file(s) available to AI
            </div>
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
          placeholder={workspaceRoot ? "Ask about your project..." : "Open a workspace first..."}
          submitLabel={<Send className="svg-color-stroke-primary" />}
          disabled={isGenerating || !workspaceRoot}
        />
      </div>
    </div>
  );
};

export default withAuth(ChatBot);