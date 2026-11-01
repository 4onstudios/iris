import React, { useEffect, useRef, useState } from "react";
import { agentHeaders, initDesktopConnection, resolveApiUrl } from "../library/agentApi";
import { ICON_SIZE } from "../library/iconSizes";
import { Close, Integrate, Key, Refresh } from "./icons";

type ConnectionStatus = {
  source: "default" | "settings" | "environment";
  config: { url: string; provider?: string } | null;
};

const requestConnection = async (
  method: "GET" | "PUT" | "DELETE",
  signal: AbortSignal,
  config?: { url: string; provider?: string },
): Promise<ConnectionStatus> => {
  await initDesktopConnection();
  signal.throwIfAborted();
  const response = await fetch(resolveApiUrl("/api/agent/ahp-connection"), {
    method,
    headers: { "Content-Type": "application/json", ...agentHeaders() },
    ...(config ? { body: JSON.stringify(config) } : {}),
    cache: "no-store",
    signal,
  });
  const payload = await response.json();
  signal.throwIfAborted();
  if (!response.ok || !payload.success) throw new Error(payload.error || "Unable to update the AHP connection.");
  return payload;
};

const AhpConnectionSettings = () => {
  const [connection, setConnection] = useState<ConnectionStatus | null>(null);
  const [url, setUrl] = useState("");
  const [provider, setProvider] = useState("");
  const [showUrl, setShowUrl] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    void requestConnection("GET", controller.signal).then((status) => {
      if (controller.signal.aborted) return;
      setConnection(status);
      setUrl(status.config?.url || "");
      setProvider(status.config?.provider || "");
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Unable to load the AHP connection.");
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => { request.current?.abort(); };
  }, [reload]);

  const updateConnection = async (method: "PUT" | "DELETE") => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const status = await requestConnection(method, controller.signal,
        method === "PUT" ? { url: url.trim(), ...(provider.trim() ? { provider: provider.trim() } : {}) } : undefined);
      if (controller.signal.aborted) return;
      setConnection(status);
      setUrl(status.config?.url || "");
      setProvider(status.config?.provider || "");
      setMessage(method === "PUT" ? "Connection verified and saved." : "Disconnected. Local ACP restored.");
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Unable to update the AHP connection.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const managed = connection?.source === "environment";
  const canDisconnect = connection?.source === "settings" || (Boolean(error) && !managed);
  const disabled = busy || managed || !connection;
  return (
    <div className="settings-list ahp-connection-settings">
      <div className="ahp-connection-status" role="status" aria-live="polite">
        <span className="setting-label">Chat Connection</span>
        <span>{busy ? "Checking connection..." : connection?.config ? "AHP selected" : connection ? "Local ACP (default)" : "Unavailable"}</span>
        {managed && <span className="api-key-status configured">Managed by environment</span>}
      </div>
      <form className="ahp-connection-form" onSubmit={(event) => { event.preventDefault(); void updateConnection("PUT"); }}>
        <div className="ahp-connection-field">
          <label className="setting-label" htmlFor="ahp-host-url">Host URL</label>
          <div className="api-key-input-group">
            <input id="ahp-host-url" className="setting-text-input" type={showUrl ? "text" : "password"}
              value={url} onChange={(event) => setUrl(event.target.value)} placeholder="ws://127.0.0.1:8765/ahp"
              autoComplete="off" spellCheck={false} required disabled={disabled} />
            <button type="button" className="api-key-toggle-btn" onClick={() => setShowUrl(!showUrl)}
              title={showUrl ? "Hide host URL" : "Show host URL"} aria-label={showUrl ? "Hide host URL" : "Show host URL"} aria-pressed={showUrl}>
              <Key width={ICON_SIZE.control} height={ICON_SIZE.control} />
            </button>
          </div>
        </div>
        <div className="ahp-connection-field">
          <label className="setting-label" htmlFor="ahp-provider">Provider (optional)</label>
          <input id="ahp-provider" className="setting-text-input" type="text" value={provider}
            onChange={(event) => setProvider(event.target.value)} placeholder="Selected agent" autoComplete="off" spellCheck={false} disabled={disabled} />
        </div>
        <div className="api-keys-actions ahp-connection-actions">
          <button type="submit" className="api-keys-save-btn" disabled={disabled || !url.trim()}>
            <Integrate width={ICON_SIZE.control} height={ICON_SIZE.control} />
            Connect AHP
          </button>
          {canDisconnect && <button type="button" className="api-keys-test-btn" disabled={busy || managed} onClick={() => void updateConnection("DELETE")}>
            <Close width={ICON_SIZE.control} height={ICON_SIZE.control} />
            Disconnect
          </button>}
          {!connection && !busy && <button type="button" className="api-keys-test-btn" onClick={() => setReload(reload + 1)}>
            <Refresh width={ICON_SIZE.control} height={ICON_SIZE.control} />
            Retry
          </button>}
        </div>
      </form>
      {error && <p className="ahp-connection-feedback error" role="alert">{error}</p>}
      {message && <p className="ahp-connection-feedback" role="status">{message}</p>}
    </div>
  );
};

export default AhpConnectionSettings;