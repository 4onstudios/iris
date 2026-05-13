import React, { useState, useEffect } from "react";
import { useObservability } from "../contexts/ObservabilityContext";
import { useAgent } from "../contexts/AgentContext";
import { knowledgeGraph } from "../library/knowledgeGraph";
import {
  Search,
  AiAgent,
  BarChart,
  Activity,
  Edit,
  Broadcast,
  Target,
  Coins,
  DollarSign,
  Warning,
  Zap,
  CheckMark,
  CircleOutline,
  Close,
} from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import "../styles/ObservabilityDashboard.css";

const ObservabilityDashboard = ({ isOpen, onClose }) => {
  const { metrics, events, logs, clearLogs, getSnapshot } = useObservability();
  const { results, isRunning, currentTask, progress, steps } = useAgent();
  const [activeTab, setActiveTab] = useState("metrics");
  const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
  const [autoRefresh, setAutoRefresh] = useState(true);

  useEffect(() => {
    if (autoRefresh) {
      const interval = setInterval(() => {
        setGraphData(knowledgeGraph.exportGraph());
      }, 3000);

      return () => clearInterval(interval);
    }
  }, [autoRefresh]);

  if (!isOpen) return null;

  const formatCurrency = (value) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 4,
    }).format(value);
  };

  const formatNumber = (value) => {
    return new Intl.NumberFormat("en-US").format(value);
  };

  const downloadSnapshot = () => {
    const snapshot = getSnapshot();
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `observability-snapshot-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="observability-dashboard">
      <div className="dashboard-header">
        <h2>
          <Search
            width={ICON_SIZE.metric}
            height={ICON_SIZE.metric}
            style={{ verticalAlign: "middle", marginRight: 6 }}
          />{" "}
          Observability Dashboard
        </h2>
        <div className="header-actions">
          <button
            className="refresh-toggle"
            onClick={() => setAutoRefresh(!autoRefresh)}
          >
            {autoRefresh ? "Pause" : "Resume"}
          </button>
          <button className="download-btn" onClick={downloadSnapshot}>
            Export
          </button>
          <button className="close-btn" onClick={onClose}>
            <Close width={ICON_SIZE.control} height={ICON_SIZE.control} />
          </button>
        </div>
      </div>

      <div className="dashboard-tabs">
        <button
          className={activeTab === "metrics" ? "active" : ""}
          onClick={() => setActiveTab("metrics")}
        >
          <BarChart
            width={14}
            height={14}
            style={{ verticalAlign: "middle", marginRight: 4 }}
          />{" "}
          Metrics
        </button>
        <button
          className={activeTab === "graph" ? "active" : ""}
          onClick={() => setActiveTab("graph")}
        >
          <Activity
            width={14}
            height={14}
            style={{ verticalAlign: "middle", marginRight: 4 }}
          />{" "}
          Knowledge Graph
        </button>
        <button
          className={activeTab === "events" ? "active" : ""}
          onClick={() => setActiveTab("events")}
        >
          <Broadcast
            width={14}
            height={14}
            style={{ verticalAlign: "middle", marginRight: 4 }}
          />{" "}
          Events
        </button>
        <button
          className={activeTab === "agent" ? "active" : ""}
          onClick={() => setActiveTab("agent")}
        >
          <AiAgent
            width={14}
            height={14}
            style={{ verticalAlign: "middle", marginRight: 4 }}
          />{" "}
          Agent Activity
        </button>
        <button
          className={activeTab === "logs" ? "active" : ""}
          onClick={() => setActiveTab("logs")}
        >
          <Edit
            width={14}
            height={14}
            style={{ verticalAlign: "middle", marginRight: 4 }}
          />{" "}
          Logs
        </button>
      </div>

      <div className="dashboard-content">
        {activeTab === "metrics" && (
          <div className="metrics-view">
            <div className="metric-cards">
              <MetricCard
                title="Total Requests"
                value={formatNumber(metrics.totalRequests)}
                icon={<Target width={ICON_SIZE.metric} height={ICON_SIZE.metric} />}
                color="blue"
              />
              <MetricCard
                title="Tokens Used"
                value={formatNumber(metrics.totalTokens)}
                icon={<Coins width={ICON_SIZE.metric} height={ICON_SIZE.metric} />}
                color="purple"
              />
              <MetricCard
                title="Tokens Saved"
                value={formatNumber(metrics.tokensSaved)}
                icon={<DollarSign width={ICON_SIZE.metric} height={ICON_SIZE.metric} />}
                color="green"
              />
              <MetricCard
                title="Cache Hit Rate"
                value={`${metrics.cacheHitRate.toFixed(1)}%`}
                icon={<Zap width={ICON_SIZE.metric} height={ICON_SIZE.metric} />}
                color="orange"
              />
              <MetricCard
                title="Cost Saved"
                value={formatCurrency(metrics.costSaved)}
                icon={<DollarSign width={ICON_SIZE.metric} height={ICON_SIZE.metric} />}
                color="green"
              />
              <MetricCard
                title="Error Rate"
                value={`${(metrics.errorRate * 100).toFixed(2)}%`}
                icon={<Warning width={ICON_SIZE.metric} height={ICON_SIZE.metric} />}
                color="red"
              />
            </div>

            <div className="chart-section">
              <h3>
                <BarChart
                  width={16}
                  height={16}
                  style={{ verticalAlign: "middle", marginRight: 6 }}
                />{" "}
                Token Efficiency
              </h3>
              <TokenEfficiencyChart
                used={metrics.totalTokens}
                saved={metrics.tokensSaved}
              />
            </div>

            <div className="kg-stats">
              <h3>
                <Activity
                  width={16}
                  height={16}
                  style={{ verticalAlign: "middle", marginRight: 6 }}
                />{" "}
                Knowledge Graph Statistics
              </h3>
              <KnowledgeGraphStats />
            </div>
          </div>
        )}

        {activeTab === "graph" && (
          <div className="graph-view">
            <div className="graph-info">
              <p>
                <strong>Nodes:</strong> {graphData.nodes.length}
              </p>
              <p>
                <strong>Edges:</strong> {graphData.edges.length}
              </p>
            </div>
            <GraphVisualization
              nodes={graphData.nodes}
              edges={graphData.edges}
            />
          </div>
        )}

        {activeTab === "events" && (
          <div className="events-view">
            <div className="events-header">
              <h3>
                <Broadcast
                  width={16}
                  height={16}
                  style={{ verticalAlign: "middle", marginRight: 6 }}
                />{" "}
                Recent Events ({events.length})
              </h3>
              <button className="clear-btn" onClick={clearLogs}>
                Clear
              </button>
            </div>
            <div className="events-list">
              {events.map((event) => (
                <EventItem key={event.id} event={event} />
              ))}
              {events.length === 0 && (
                <p className="empty-state">No events yet</p>
              )}
            </div>
          </div>
        )}

        {activeTab === "agent" && (
          <div className="agent-view">
            {isRunning && (
              <div className="current-task">
                <h3>
                  <AiAgent
                    width={16}
                    height={16}
                    style={{ verticalAlign: "middle", marginRight: 6 }}
                  />{" "}
                  Current Task: {currentTask?.name}
                </h3>
                <div className="progress-bar">
                  <div
                    className="progress-fill"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <p>{progress.toFixed(0)}% complete</p>
                <div className="steps-list">
                  {steps.map((step, idx) => (
                    <StepItem key={idx} step={step} />
                  ))}
                </div>
              </div>
            )}

            <div className="task-history">
              <h3>
                <Edit
                  width={16}
                  height={16}
                  style={{ verticalAlign: "middle", marginRight: 6 }}
                />{" "}
                Task History ({results.length})
              </h3>
              <div className="history-list">
                {results.map((result) => (
                  <TaskResultItem key={result.id} result={result} />
                ))}
                {results.length === 0 && (
                  <p className="empty-state">No completed tasks yet</p>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === "logs" && (
          <div className="logs-view">
            <div className="logs-header">
              <h3>
                <Edit
                  width={16}
                  height={16}
                  style={{ verticalAlign: "middle", marginRight: 6 }}
                />{" "}
                System Logs ({logs.length})
              </h3>
              <button className="clear-btn" onClick={clearLogs}>
                Clear
              </button>
            </div>
            <div className="logs-list">
              {logs.map((log) => (
                <LogItem key={log.id} log={log} />
              ))}
              {logs.length === 0 && <p className="empty-state">No logs yet</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// Sub-components
const MetricCard = ({ title, value, icon, color }) => (
  <div className={`metric-card ${color}`}>
    <div className="metric-icon">{icon}</div>
    <div className="metric-content">
      <div className="metric-title">{title}</div>
      <div className="metric-value">{value}</div>
    </div>
  </div>
);

const TokenEfficiencyChart = ({ used, saved }) => {
  const total = used + saved;
  const savedPercentage = total > 0 ? (saved / total) * 100 : 0;

  return (
    <div className="efficiency-chart">
      <div className="chart-bars">
        <div
          className="bar used"
          style={{ width: `${100 - savedPercentage}%` }}
        >
          <span>Used: {used}</span>
        </div>
        <div className="bar saved" style={{ width: `${savedPercentage}%` }}>
          <span>Saved: {saved}</span>
        </div>
      </div>
      <div className="chart-legend">
        <div className="legend-item">
          <span className="legend-color used"></span>
          <span>Tokens Used</span>
        </div>
        <div className="legend-item">
          <span className="legend-color saved"></span>
          <span>Tokens Saved ({savedPercentage.toFixed(1)}%)</span>
        </div>
      </div>
    </div>
  );
};

const KnowledgeGraphStats = () => {
  const [stats, setStats] = useState(null);

  useEffect(() => {
    const updateStats = () => {
      setStats(knowledgeGraph.getStatistics());
    };

    updateStats();
    const interval = setInterval(updateStats, 2000);

    return () => clearInterval(interval);
  }, []);

  if (!stats) return <p>Loading...</p>;

  return (
    <div className="kg-stats-grid">
      <div className="stat-item">
        <span className="stat-label">Nodes</span>
        <span className="stat-value">{stats.nodeCount}</span>
      </div>
      <div className="stat-item">
        <span className="stat-label">Cache Size</span>
        <span className="stat-value">{stats.cacheSize}</span>
      </div>
      <div className="stat-item">
        <span className="stat-label">Cache Hits</span>
        <span className="stat-value">{stats.cacheHits}</span>
      </div>
      <div className="stat-item">
        <span className="stat-label">Cache Misses</span>
        <span className="stat-value">{stats.cacheMisses}</span>
      </div>
      <div className="stat-item">
        <span className="stat-label">Hit Rate</span>
        <span className="stat-value">{stats.hitRate}</span>
      </div>
      <div className="stat-item">
        <span className="stat-label">Cost Saved</span>
        <span className="stat-value">${stats.estimatedCostSaved}</span>
      </div>
    </div>
  );
};

const GraphVisualization = ({ nodes, edges }) => (
  <div className="graph-visualization">
    <svg width="100%" height="400">
      {/* Simple visualization - can be enhanced with D3.js or similar */}
      {nodes.slice(0, 20).map((node, idx) => {
        const x = (idx % 5) * 150 + 50;
        const y = Math.floor(idx / 5) * 100 + 50;
        return (
          <g key={node.id}>
            <circle cx={x} cy={y} r={20} fill="#4A90E2" opacity={0.7} />
            <text
              x={x}
              y={y + 35}
              textAnchor="middle"
              fill="#fff"
              fontSize="10"
            >
              {node.label?.substring(0, 15)}
            </text>
          </g>
        );
      })}
    </svg>
    <p className="graph-note">Displaying {nodes.length} nodes and {edges.length} edges</p>
    {nodes.length > 20 && (
      <p className="graph-note">Showing first 20 nodes of {nodes.length}</p>
    )}
  </div>
);

const EventItem = ({ event }) => (
  <div className={`event-item ${event.level}`}>
    <span className="event-time">
      {new Date(event.timestamp).toLocaleTimeString()}
    </span>
    <span className="event-type">{event.type}</span>
    <span className="event-data">
      {JSON.stringify(event.data).substring(0, 100)}
    </span>
  </div>
);

const StepItem = ({ step }) => (
  <div className={`step-item ${step.status}`}>
    <span className="step-status">
      {step.status === "running" && <CircleOutline width={ICON_SIZE.status} height={ICON_SIZE.status} />}
      {step.status === "complete" && <CheckMark width={ICON_SIZE.status} height={ICON_SIZE.status} />}
      {step.status === "error" && <Warning width={ICON_SIZE.status} height={ICON_SIZE.status} />}
    </span>
    <span className="step-name">{step.name}</span>
  </div>
);

const TaskResultItem = ({ result }) => (
  <div className="task-result-item">
    <div className="result-header">
      <strong>{result.task}</strong>
      <span className="result-time">{result.timestamp}</span>
    </div>
    <div className="result-body">
      <pre>{JSON.stringify(result.result, null, 2)}</pre>
    </div>
  </div>
);

const LogItem = ({ log }) => (
  <div className={`log-item ${log.level}`}>
    <span className="log-time">
      {new Date(log.timestamp).toLocaleTimeString()}
    </span>
    <span className="log-level">{log.level}</span>
    <span className="log-message">{log.message}</span>
  </div>
);

export default ObservabilityDashboard;
