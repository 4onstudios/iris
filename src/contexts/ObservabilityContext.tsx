import React, { createContext, useContext, useState, useCallback } from "react";

export type LogEntry = {
  id: string;
  timestamp: number;
  level: "info" | "warn" | "error" | "debug";
  message: string;
  data?: unknown;
};

type ObservabilityContextType = {
  logs: LogEntry[];
  addLog: (entry: Omit<LogEntry, "id" | "timestamp">) => void;
  clearLogs: () => void;
};

const ObservabilityContext = createContext<ObservabilityContextType>({
  logs: [],
  addLog: () => {},
  clearLogs: () => {},
});

export const ObservabilityProvider = ({
  children,
}: {
  children?: React.ReactNode;
}) => {
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const addLog = useCallback((entry: Omit<LogEntry, "id" | "timestamp">) => {
    setLogs((prev) => [
      ...prev,
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        timestamp: Date.now(),
      },
    ]);
  }, []);

  const clearLogs = useCallback(() => {
    setLogs([]);
  }, []);

  return (
    <ObservabilityContext.Provider value={{ logs, addLog, clearLogs }}>
      {children}
    </ObservabilityContext.Provider>
  );
};

export const useObservability = () => useContext(ObservabilityContext);

export default ObservabilityContext;
