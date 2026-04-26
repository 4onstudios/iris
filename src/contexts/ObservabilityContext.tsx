import React, { createContext, useContext, useState, useEffect } from "react";
import { eventBus, Events } from "../library/eventBus";
import { knowledgeGraph } from "../library/knowledgeGraph";

/**
 * Observability Context
 * Provides real-time insights into agent operations, token usage, and system health
 */

const ObservabilityContext = createContext<any>(null);

export const useObservability = () => {
  const context = useContext(ObservabilityContext);
  if (!context) {
    return {
      metrics: {},
      events: [],
      logs: [],
      trackMetric: () => {},
      clearLogs: () => {},
    };
  }
  return context;
};

export const ObservabilityProvider = ({ children }) => {
  const [metrics, setMetrics] = useState({
    totalRequests: 0,
    totalTokens: 0,
    tokensSaved: 0,
    cacheHitRate: 0,
    avgResponseTime: 0,
    errorRate: 0,
    costSaved: 0,
  });

  const [events, setEvents] = useState([]);
  const [logs, setLogs] = useState([]);
  const maxEvents = 100;
  const maxLogs = 200;

  // Track token usage
  useEffect(() => {
    const getNumericField = (data: unknown, field: string) => {
      if (!data || typeof data !== "object") {
        return 0;
      }

      const value = (data as Record<string, unknown>)[field];
      return typeof value === "number" ? value : 0;
    };

    const unsubscribeToken = eventBus.subscribe(Events.TOKEN_USAGE, (data) => {
      setMetrics((prev) => ({
        ...prev,
        totalRequests: prev.totalRequests + 1,
        totalTokens: prev.totalTokens + getNumericField(data, "tokens"),
      }));

      logEvent("token_usage", data);
    });

    const unsubscribeCacheHit = eventBus.subscribe(Events.CACHE_HIT, (data) => {
      const tokensSaved = getNumericField(data, "tokensSaved");

      setMetrics((prev) => ({
        ...prev,
        tokensSaved: prev.tokensSaved + tokensSaved,
        costSaved: prev.costSaved + tokensSaved * 0.00002,
      }));

      logEvent("cache_hit", data);
    });

    const unsubscribeCacheMiss = eventBus.subscribe(
      Events.CACHE_MISS,
      (data) => {
        logEvent("cache_miss", data);
      }
    );

    const unsubscribeAgentStart = eventBus.subscribe(
      Events.AGENT_START,
      (data) => {
        logEvent("agent_start", data);
      }
    );

    const unsubscribeAgentStep = eventBus.subscribe(
      Events.AGENT_STEP,
      (data) => {
        logEvent("agent_step", data);
      }
    );

    const unsubscribeAgentComplete = eventBus.subscribe(
      Events.AGENT_COMPLETE,
      (data) => {
        logEvent("agent_complete", data);
      }
    );

    const unsubscribeAgentError = eventBus.subscribe(
      Events.AGENT_ERROR,
      (data) => {
        setMetrics((prev) => ({
          ...prev,
          errorRate:
            (prev.errorRate * prev.totalRequests + 1) /
            (prev.totalRequests + 1),
        }));
        logEvent("agent_error", data, "error");
      }
    );

    const unsubscribeContextUpdate = eventBus.subscribe(
      Events.CONTEXT_UPDATE,
      (data) => {
        logEvent("context_update", data);
      }
    );

    return () => {
      unsubscribeToken();
      unsubscribeCacheHit();
      unsubscribeCacheMiss();
      unsubscribeAgentStart();
      unsubscribeAgentStep();
      unsubscribeAgentComplete();
      unsubscribeAgentError();
      unsubscribeContextUpdate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update cache hit rate periodically
  useEffect(() => {
    const interval = setInterval(() => {
      const kgStats = knowledgeGraph.getStatistics();
      setMetrics((prev) => ({
        ...prev,
        cacheHitRate: parseFloat(kgStats.hitRate) || 0,
        tokensSaved: kgStats.totalTokensSaved || prev.tokensSaved,
        costSaved: parseFloat(kgStats.estimatedCostSaved) || prev.costSaved,
      }));
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  const logEvent = (type, data, level = "info") => {
    const event = {
      id: Date.now() + Math.random(),
      type,
      level,
      data,
      timestamp: new Date().toISOString(),
    };

    setEvents((prev) => {
      const updated = [event, ...prev];
      return updated.slice(0, maxEvents);
    });

    setLogs((prev) => {
      const log = {
        ...event,
        message: formatLogMessage(type, data),
      };
      const updated = [log, ...prev];
      return updated.slice(0, maxLogs);
    });
  };

  const formatLogMessage = (type, data) => {
    switch (type) {
      case "token_usage":
        return `Token usage: ${data.tokens} tokens${
          data.cached ? " (cached)" : ""
        }`;
      case "cache_hit":
        return `Cache hit! Saved ${data.tokensSaved} tokens (total: ${data.totalSaved})`;
      case "cache_miss":
        return "Cache miss for query";
      case "agent_start":
        return `Agent started: ${data.task || "unknown task"}`;
      case "agent_step":
        return `Agent step: ${data.step || "processing"}`;
      case "agent_complete":
        return `Agent completed: ${data.result || "success"}`;
      case "agent_error":
        return `Agent error: ${data.error || "unknown error"}`;
      case "context_update":
        return `Context updated: ${data.type} (${data.nodeCount || 0} nodes)`;
      default:
        return `Event: ${type}`;
    }
  };

  const trackMetric = (name, value) => {
    setMetrics((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const clearLogs = () => {
    setEvents([]);
    setLogs([]);
  };

  const getSnapshot = () => {
    const kgStats = knowledgeGraph.getStatistics();
    const eventBusStats = eventBus.getStatistics();

    return {
      metrics,
      knowledgeGraph: kgStats,
      eventBus: eventBusStats,
      recentEvents: events.slice(0, 10),
      timestamp: new Date().toISOString(),
    };
  };

  const value = {
    metrics,
    events,
    logs,
    trackMetric,
    clearLogs,
    logEvent,
    getSnapshot,
  };

  return (
    <ObservabilityContext.Provider value={value}>
      {children}
    </ObservabilityContext.Provider>
  );
};

export default ObservabilityContext;
