import React, { useState, useEffect, useRef } from "react";
import { useObservability } from "../contexts/ObservabilityContext";
import { useAgent } from "../contexts/AgentContext";
import { eventBus } from "../library/eventBus";
import { ICON_SIZE } from "../library/iconSizes";
import { AiAgent, BarChart, CheckMark, CircleOutline } from "./icons";
import "../styles/ObservabilityPanel.css";

const ObservabilityPanel = () => {
  const { metrics } = useObservability();
  const { isRunning, currentTask, progress, steps } = useAgent();
  const [recentActivity, setRecentActivity] = useState([]);
  const [filter, setFilter] = useState("all"); // all, agent, cache, events
  const activityRef = useRef(null);
  const maxActivityItems = 50;

  useEffect(() => {
    const handlers = [];

    // Subscribe to all relevant events
    const eventTypes = [
      "FILE_OPEN",
      "FILE_CLOSE",
      "FILE_SAVE",
      "CODE_CHANGE",
      "CACHE_HIT",
      "CACHE_MISS",
      "CHAT_MESSAGE",
      "AGENT_START",
      "AGENT_PROGRESS",
      "AGENT_COMPLETE",
      "AGENT_ERROR",
      "ERROR",
      "TOKEN_USAGE",
    ];

    eventTypes.forEach((eventType) => {
      const handler = (data) => {
        const activity = {
          id: Date.now() + Math.random(),
          type: eventType,
          timestamp: new Date(),
          data: data,
          category: categorizeEvent(eventType),
        };

        setRecentActivity((prev) => {
          const newActivity = [activity, ...prev];
          return newActivity.slice(0, maxActivityItems);
        });
      };

      handlers.push(eventBus.subscribe(eventType, handler));
    });

    return () => {
      handlers.forEach((unsubscribe) => unsubscribe());
    };
  }, []);

  // Auto-scroll to top when new activity arrives
  useEffect(() => {
    if (activityRef.current) {
      activityRef.current.scrollTop = 0;
    }
  }, [recentActivity]);

  const categorizeEvent = (eventType) => {
    if (eventType.startsWith("AGENT_")) return "agent";
    if (eventType.startsWith("CACHE_")) return "cache";
    if (
      ["FILE_OPEN", "FILE_CLOSE", "FILE_SAVE", "CODE_CHANGE"].includes(
        eventType,
      )
    )
      return "file";
    if (eventType === "CHAT_MESSAGE") return "chat";
    return "system";
  };

  const getEventIcon = (type) => {
    const icons = {
      FILE_OPEN: "📂",
      FILE_CLOSE: "📁",
      FILE_SAVE: "💾",
      CODE_CHANGE: "✏️",
      CACHE_HIT: "⚡",
      CACHE_MISS: "🔍",
      CHAT_MESSAGE: "💬",
      AGENT_START: "🤖",
      AGENT_PROGRESS: "⚙️",
      AGENT_COMPLETE: "✅",
      AGENT_ERROR: "❌",
      ERROR: "⚠️",
      TOKEN_USAGE: "🎯",
    };
    return icons[type] || "•";
  };

  const getEventColor = (category) => {
    const colors = {
      agent: "#4CAF50",
      cache: "#2196F3",
      file: "#9C27B0",
      chat: "#FF9800",
      system: "#607D8B",
    };
    return colors[category] || "#999";
  };

  const formatTimestamp = (date) => {
    return date.toLocaleTimeString("en-US", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const formatEventData = (type, data) => {
    switch (type) {
      case "FILE_OPEN":
        return `Opened ${data.name}`;
      case "FILE_CLOSE":
        return `Closed ${data.name}`;
      case "FILE_SAVE":
        return `Saved ${data.name}`;
      case "CODE_CHANGE":
        return `Modified ${data.fileName || "file"}`;
      case "CACHE_HIT":
        return `Cache hit: ${data.nodeId}`;
      case "CACHE_MISS":
        return `Cache miss: ${data.nodeId}`;
      case "CHAT_MESSAGE":
        return `Chat: ${data.message?.substring(0, 50)}...`;
      case "AGENT_START":
        return `Agent started: ${data.task}`;
      case "AGENT_PROGRESS":
        return `${data.step || "Processing"}... ${data.progress || 0}%`;
      case "AGENT_COMPLETE":
        return `Completed: ${data.task}`;
      case "AGENT_ERROR":
        return `Error: ${data.error}`;
      case "TOKEN_USAGE":
        return `Used ${data.tokens} tokens`;
      default:
        return JSON.stringify(data).substring(0, 60);
    }
  };

  const filteredActivity = recentActivity.filter((activity) => {
    if (filter === "all") return true;
    return activity.category === filter;
  });

  const cacheHitRate =
    metrics.totalRequests > 0
      ? ((metrics.cacheHits / metrics.totalRequests) * 100).toFixed(1)
      : 0;

  return (
    <div className="observability-panel">
      <div className="panel-header">
        <div className="panel-title">
          <span className="pulse-dot"></span>
          OBSERVABILITY
        </div>
      </div>

      {/* Live Metrics Summary */}
      <div className="metrics-summary">
        <div className="metric-compact">
          <span className="metric-label">Requests</span>
          <span className="metric-value">{metrics.totalRequests}</span>
        </div>
        <div className="metric-compact">
          <span className="metric-label">Cache Hit</span>
          <span className="metric-value success">{cacheHitRate}%</span>
        </div>
        <div className="metric-compact">
          <span className="metric-label">Tokens</span>
          <span className="metric-value">
            {metrics.totalTokens.toLocaleString()}
          </span>
        </div>
        <div className="metric-compact">
          <span className="metric-label">Saved</span>
          <span className="metric-value success">
            {metrics.tokensSaved.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Agent Status */}
      {isRunning && currentTask && (
        <div className="agent-status">
          <div className="agent-status-header">
            <AiAgent className="agent-icon" width={ICON_SIZE.control} height={ICON_SIZE.control} />
            <span className="agent-task">{currentTask}</span>
          </div>
          <div className="agent-progress">
            <div
              className="agent-progress-bar"
              style={{ width: `${progress}%` }}
            ></div>
          </div>
          {steps && steps.length > 0 && (
            <div className="agent-steps">
              {steps.slice(-3).map((step, idx) => (
                <div key={idx} className="agent-step">
                  {step.completed ? (
                    <CheckMark
                      width={12}
                      height={12}
                      color="var(--color-success, #4caf50)"
                    />
                  ) : (
                    <CircleOutline
                      width={12}
                      height={12}
                      color="var(--color-muted, #888)"
                    />
                  )}{" "}
                  {step.description}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filter Buttons */}
      <div className="filter-buttons">
        {["all", "agent", "cache", "file", "chat"].map((f) => (
          <button
            key={f}
            className={`filter-btn ${filter === f ? "active" : ""}`}
            onClick={() => setFilter(f)}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Activity Stream */}
      <div className="activity-stream" ref={activityRef}>
        <div className="activity-header">
          <span>RECENT ACTIVITY</span>
          <span className="activity-count">
            {filteredActivity.length} events
          </span>
        </div>

        {filteredActivity.length === 0 ? (
          <div className="empty-activity">
            <BarChart
              className="empty-icon"
              width={ICON_SIZE.emptyState}
              height={ICON_SIZE.emptyState}
            />
            <div className="empty-text">No activity yet</div>
            <div className="empty-subtext">
              Events will appear here as you use the system
            </div>
          </div>
        ) : (
          <div className="activity-list">
            {filteredActivity.map((activity) => (
              <div
                key={activity.id}
                className={`activity-item ${activity.category}`}
              >
                <div className="activity-time">
                  {formatTimestamp(activity.timestamp)}
                </div>
                <div className="activity-content">
                  <span
                    className="activity-icon"
                    style={{ color: getEventColor(activity.category) }}
                  >
                    {getEventIcon(activity.type)}
                  </span>
                  <span className="activity-text">
                    {formatEventData(activity.type, activity.data)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer Stats */}
      <div className="panel-footer">
        <div className="footer-stat">
          <span className="footer-label">Errors:</span>
          <span className="footer-value">{metrics.errors || 0}</span>
        </div>
        <div className="footer-stat">
          <span className="footer-label">Cost Saved:</span>
          <span className="footer-value success">
            ${(metrics.estimatedSavings || 0).toFixed(4)}
          </span>
        </div>
      </div>
    </div>
  );
};

export default ObservabilityPanel;
