import React, { useEffect, useRef, useState } from "react";
import { Terminal as Xterm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { bindXterm } from "@4onstudios/iris-extensions/adapters/xterm";
import type { Terminal } from "@4onstudios/iris-extensions";
import "../terminal/Xterm.css";

export default function ExtensionTerminalView({ terminal, onClose }: { terminal: Terminal; onClose(): void }) {
  const container = useRef<HTMLDivElement>(null);
  const [terminalError, setTerminalError] = useState("");
  useEffect(() => {
    if (!container.current) return;
    const view = new Xterm({ cursorBlink: true, convertEol: true });
    const fit = new FitAddon();
    view.loadAddon(fit);
    view.open(container.current);
    let failed = false;
    // The SDK adapter currently declares an xterm 5 peer but only uses public APIs.
    const binding = bindXterm(view as unknown as Parameters<typeof bindXterm>[0], terminal, (error) => {
      if (failed) return;
      failed = true;
      const message = error instanceof Error ? error.message : String(error);
      console.error("[extensions] terminal view", error);
      setTerminalError(message);
      terminal.dispose();
    });
    let disposed = false;
    const safeFit = () => {
      if (disposed || !container.current?.isConnected) return;
      try {
        fit.fit();
      } catch (error) {
        if (!disposed) {
          console.warn("[extensions] failed to fit terminal view:", error);
        }
      }
    };
    const observer = new ResizeObserver(safeFit);
    observer.observe(container.current);
    safeFit();
    view.focus();
    return () => {
      disposed = true;
      observer.disconnect();
      binding.dispose();
      view.dispose();
    };
  }, [terminal]);

  return <div className="extension-terminal-view" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
    <div className="terminal-header" style={{ display: "flex", alignItems: "center", gap: 12, padding: "4px 8px" }}>
      <span>Extension terminal</span>
      <button className="terminal-control-btn" type="button" onClick={onClose}>Close extension terminal</button>
    </div>
    {terminalError && <div role="alert">Extension terminal stopped: {terminalError}</div>}
    <div className="terminal-xterm" ref={container} style={{ flex: 1, minHeight: 0 }} />
  </div>;
}
