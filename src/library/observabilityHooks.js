import { useEffect, useCallback } from "react";
import { eventBus, Events } from "../library/eventBus";
import { knowledgeGraph } from "../library/knowledgeGraph";

/**
 * Hook to track file operations with event emission
 */
export const useFileTracking = () => {
  const trackFileOpen = useCallback((file) => {
    eventBus.emit(Events.FILE_OPEN, {
      path: file.path,
      name: file.name,
      timestamp: Date.now(),
    });

    // Index file in knowledge graph
    if (file.content != null) {
      knowledgeGraph.indexFile({
        path: file.path,
        name: file.name,
        content: file.content,
        language: detectLanguage(file.path),
      });
    }
  }, []);

  const trackFileClose = useCallback((filePath) => {
    eventBus.emit(Events.FILE_CLOSE, {
      path: filePath,
      timestamp: Date.now(),
    });
  }, []);

  const trackFileSave = useCallback((file) => {
    eventBus.emit(Events.FILE_SAVE, {
      path: file.path,
      timestamp: Date.now(),
    });
  }, []);

  const trackCodeChange = useCallback((filePath, content) => {
    eventBus.emit(Events.CODE_CHANGE, {
      filePath,
      content,
      timestamp: Date.now(),
    });
  }, []);

  return {
    trackFileOpen,
    trackFileClose,
    trackFileSave,
    trackCodeChange,
  };
};

/**
 * Hook to integrate chat with knowledge graph
 */
export const useSmartContext = () => {
  const queryContext = useCallback((params) => {
    const { activeFile, openFiles, maxTokens = 4000 } = params;

    // Emit context query event
    eventBus.emit(Events.CONTEXT_QUERY, {
      type: "chat_context",
      id: activeFile,
      relatedFiles: openFiles,
      maxTokens,
    });

    // Query knowledge graph
    const context = knowledgeGraph.queryContext({
      type: "file",
      id: activeFile,
      relatedFiles: openFiles,
      maxTokens,
    });

    return context;
  }, []);

  return { queryContext };
};

/**
 * Hook for agent operations tracking
 */
export const useAgentTracking = () => {
  const trackAgentStart = useCallback((task) => {
    eventBus.emit(Events.AGENT_START, {
      task: task.name || "Unknown task",
      type: task.type || "general",
      timestamp: Date.now(),
    });
  }, []);

  const trackAgentStep = useCallback((step) => {
    eventBus.emit(Events.AGENT_STEP, {
      step: step.name || "Processing",
      timestamp: Date.now(),
    });
  }, []);

  const trackAgentComplete = useCallback((result) => {
    eventBus.emit(Events.AGENT_COMPLETE, {
      result,
      timestamp: Date.now(),
    });
  }, []);

  const trackAgentError = useCallback((error) => {
    eventBus.emit(Events.AGENT_ERROR, {
      error: error.message || "Unknown error",
      timestamp: Date.now(),
    });
  }, []);

  return {
    trackAgentStart,
    trackAgentStep,
    trackAgentComplete,
    trackAgentError,
  };
};

/**
 * Hook for theme change tracking
 */
export const useThemeTracking = () => {
  useEffect(() => {
    const unsubscribe = eventBus.subscribe(Events.THEME_CHANGE, (data) => {
      console.log("Theme changed:", data);
    });

    return unsubscribe;
  }, []);

  const trackThemeChange = useCallback((mode) => {
    eventBus.emit(Events.THEME_CHANGE, {
      mode,
      timestamp: Date.now(),
    });
  }, []);

  return { trackThemeChange };
};

/**
 * Hook to track chat interactions
 */
export const useChatTracking = () => {
  const trackMessage = useCallback((message, context) => {
    eventBus.emit(Events.CHAT_MESSAGE, {
      message,
      contextSize: context?.length || 0,
      timestamp: Date.now(),
    });
  }, []);

  const trackResponse = useCallback((response, tokensUsed) => {
    eventBus.emit(Events.CHAT_RESPONSE, {
      response,
      tokensUsed,
      timestamp: Date.now(),
    });

    // Track token usage
    eventBus.emit(Events.TOKEN_USAGE, {
      tokens: tokensUsed,
      cached: false,
    });
  }, []);

  const trackError = useCallback((error) => {
    eventBus.emit(Events.CHAT_ERROR, {
      error: error.message || "Unknown error",
      timestamp: Date.now(),
    });
  }, []);

  return {
    trackMessage,
    trackResponse,
    trackError,
  };
};

// Utility function to detect language from file path
const detectLanguage = (filePath) => {
  const ext = filePath.split(".").pop()?.toLowerCase();
  const langMap = {
    js: "javascript",
    jsx: "jsx",
    ts: "typescript",
    tsx: "tsx",
    py: "python",
    java: "java",
    go: "go",
    rs: "rust",
    cpp: "cpp",
    c: "c",
    cs: "csharp",
    rb: "ruby",
    php: "php",
    swift: "swift",
    kt: "kotlin",
  };
  return langMap[ext] || "text";
};

export default {
  useFileTracking,
  useSmartContext,
  useAgentTracking,
  useThemeTracking,
  useChatTracking,
};
