import React, { useEffect, useRef } from "react";
import { Terminal as Xterm } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import { bindXterm } from "@4onstudios/iris-extensions/adapters/xterm";
import type { Terminal } from "@4onstudios/iris-extensions";
import "../terminal/Xterm.css";

export default function ExtensionTerminalView({ terminal, onBack }: { terminal: Terminal; onBack(): void }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!container.current) return;
    const view = new Xterm({ cursorBlink: true, convertEol: true });
    const fit = new FitAddon();
    view.loadAddon(fit);
    view.open(container.current);
    const binding = bindXterm(view, terminal, (error) => console.error("[extensions] terminal view", error));
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(container.current);
    fit.fit();
    view.focus();
    return () => { observer.disconnect(); binding.dispose(); view.dispose(); };
  }, [terminal]);

  return <div className="extension-terminal-view" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
    <div className="terminal-header" style={{ display: "flex", alignItems: "center", gap: 12, padding: "4px 8px" }}>
      <span>Extension terminal</span>
      <button className="terminal-control-btn" type="button" onClick={onBack}>Back to terminal</button>
    </div>
    <div className="terminal-xterm" ref={container} style={{ flex: 1, minHeight: 0 }} />
  </div>;
}
