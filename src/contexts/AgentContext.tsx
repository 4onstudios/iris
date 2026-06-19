import React, { createContext, useContext, useState } from "react";
import { eventBus, Events } from "../library/eventBus";
import { clearAllDiffs } from "../library/diffEventBridge";

/**
 * Agent Context
 * Manages agentic coding operations with full telemetry
 */

const AgentContext = createContext<any>(null);

export const useAgent = () => {
  const context = useContext(AgentContext);
  if (!context) {
    return {
      isRunning: false,
      currentTask: null,
      progress: 0,
      results: [],
      executeTask: async () => {},
    };
  }
  return context;
};

export const AgentProvider = ({ children }) => {
  const [isRunning, setIsRunning] = useState(false);
  const [currentTask, setCurrentTask] = useState(null);
  const [progress, setProgress] = useState(0);
  const [steps, setSteps] = useState([]);
  const [results, setResults] = useState([]);
  const [error, setError] = useState(null);

  /**
    * Execute an agentic task with telemetry
   */
  const executeTask = async (task) => {
    try {
      setIsRunning(true);
      setCurrentTask(task);
      setProgress(0);
      setSteps([]);
      setError(null);

      // Clear previous diffs before starting new agent task
      // Only keep the latest output's diffs
      clearAllDiffs();

      // Clear the global opened diffs tracker so new agent tasks can show diffs
      if (window._globalOpenedDiffs) {
        window._globalOpenedDiffs.clear();
      }

      // Emit agent start event
      eventBus.emit(Events.AGENT_START, {
        task: task.name,
        type: task.type,
        timestamp: Date.now(),
      });

      // Execute task steps
      const result = await executeSteps(task);

      // Emit completion event
      eventBus.emit(Events.AGENT_COMPLETE, {
        task: task.name,
        result,
        timestamp: Date.now(),
        duration: Date.now() - currentTask.startTime,
      });

      setResults((prev) => [
        ...prev,
        {
          id: Date.now(),
          task: task.name,
          result,
          timestamp: new Date().toISOString(),
        },
      ]);

      return result;
    } catch (err) {
      setError(err);

      eventBus.emit(Events.AGENT_ERROR, {
        task: task.name,
        error: err.message,
        timestamp: Date.now(),
      });

      throw err;
    } finally {
      setIsRunning(false);
      setCurrentTask(null);
      setProgress(0);
    }
  };

  /**
   * Execute task steps with progress tracking
   */
  const executeSteps = async (task) => {
    const { steps: taskSteps } = task;
    const totalSteps = taskSteps.length;

    for (let i = 0; i < totalSteps; i++) {
      const step = taskSteps[i];

      // Update progress
      setProgress(((i + 1) / totalSteps) * 100);

      // Emit step event
      eventBus.emit(Events.AGENT_STEP, {
        task: task.name,
        step: step.name,
        index: i,
        total: totalSteps,
        timestamp: Date.now(),
      });

      // Add step to tracking
      setSteps((prev) => [
        ...prev,
        {
          name: step.name,
          status: "running",
          timestamp: Date.now(),
        },
      ]);

      // Execute step
      try {
        await step.execute();

        // Update step status
        setSteps((prev) =>
          prev.map((s, idx) => (idx === i ? { ...s, status: "complete" } : s)),
        );
      } catch (err) {
        // Update step status
        setSteps((prev) =>
          prev.map((s, idx) =>
            idx === i
              ? {
                  ...s,
                  status: "error",
                  error: err?.message || String(err) || "Unknown error",
                }
              : s,
          ),
        );

        throw err;
      }
    }

    return { success: true, steps: taskSteps.length };
  };

  /**
   * Cancel running task
   */
  const cancelTask = () => {
    if (isRunning && currentTask) {
      setIsRunning(false);
      setCurrentTask(null);
      setProgress(0);

      eventBus.emit(Events.AGENT_ERROR, {
        task: currentTask.name,
        error: "Task cancelled by user",
        timestamp: Date.now(),
      });
    }
  };

  /**
   * Get task history
   */
  const getTaskHistory = () => {
    return results;
  };

  /**
   * Clear task history
   */
  const clearHistory = () => {
    setResults([]);
  };

  const value = {
    isRunning,
    currentTask,
    progress,
    steps,
    results,
    error,
    executeTask,
    cancelTask,
    getTaskHistory,
    clearHistory,
  };

  return (
    <AgentContext.Provider value={value}>{children}</AgentContext.Provider>
  );
};

export default AgentContext;
