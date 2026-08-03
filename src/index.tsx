import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";

import "./index.css";

// Configure @monaco-editor/react to use the locally bundled Monaco instead of
// the CDN.  The Tauri production CSP blocks external scripts (script-src 'self')
// so the default CDN fetch would fail and leave the editor blank.
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
loader.config({ monaco });

import AuthProviderWithHistory from "./auth/AuthProviderWithHistory";
import { ThemeProvider } from "./contexts/ThemeContext";
import { WorkspaceProvider } from "./contexts/WorkspaceContext";
import {
  primeDesktopWorkspaceFromLaunch,
  primeDesktopWorkspaceFromOsLaunch,
} from "./library/desktopWorkspace";
import { applyInitialZoomCssVariables } from "./library/appZoom";
import { preloadTauriImports } from "./library/tauriImport";
import { installValidationEvidenceCollectors } from "./library/validationEvidence";
import App from "./routes/App";
import Docs from "./routes/Docs";
import Landing from "./routes/Landing";
import { Navigate } from "react-router-dom";

const EDITOR_BASE_FONT_SIZE_STORAGE_KEY = "settings.editorBaseFontSize";
const DEFAULT_EDITOR_BASE_FONT_SIZE_PX = 10;

const applyInitialEditorBaseFontSizeCssVariable = () => {
  if (typeof window === "undefined") {
    return;
  }

  const raw = window.localStorage.getItem(EDITOR_BASE_FONT_SIZE_STORAGE_KEY);
  const parsed = raw !== null ? Number.parseInt(raw, 10) : NaN;
  const clamped = Number.isFinite(parsed)
    ? Math.min(100, Math.max(6, parsed))
    : DEFAULT_EDITOR_BASE_FONT_SIZE_PX;

  document.documentElement.style.setProperty(
    "--app-code-font-size-base",
    String(clamped),
  );
};

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    // Format error properly
    let formattedError: Error;
    if (error instanceof Error) {
      formattedError = error;
    } else if (typeof error === "string") {
      formattedError = new Error(error);
    } else {
      try {
        formattedError = new Error(JSON.stringify(error, null, 2));
      } catch {
        formattedError = new Error(String(error));
      }
    }
    return { hasError: true, error: formattedError };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Error caught by boundary:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100vh",
          backgroundColor: "#1e1e1e",
          color: "#ff4444",
          fontFamily: "monospace",
          padding: "20px",
        }}>
          <div>
            <h1>Application Error</h1>
            <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
              {this.state.error?.message || "Unknown error"}
              {this.state.error?.stack ? `\n\n${this.state.error.stack}` : ""}
            </pre>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const formatUnhandledReason = (reason: unknown): string => {
  if (reason instanceof Error) {
    return reason.stack || `${reason.name}: ${reason.message}`;
  }
  if (typeof reason === "string") {
    return reason;
  }
  if (reason && typeof reason === "object") {
    try {
      const str = JSON.stringify(reason, null, 2);
      return str.length > 200 ? str.substring(0, 200) + "..." : str;
    } catch (e) {
      // Handle circular references
      return Object.prototype.toString.call(reason);
    }
  }
  return String(reason);
};

const isSuppressibleRejection = (reason: unknown): boolean => {
  if (!reason || typeof reason !== "object") return false;
  const obj = reason as Record<string, unknown>;

  // Check type field
  if (obj.type === "cancelation") return true;

  // Check message/msg fields
  const msg = String(obj.msg || obj.message || "");
  if (msg.includes("cancel") || msg.includes("not available in web mode")) return true;

  return false;
};

if (typeof window !== "undefined") {
  // Log unhandled rejections with proper formatting
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    if (isSuppressibleRejection(reason)) {
      event.preventDefault();
      return;
    }
    // Log the formatted reason so we can see what's actually happening
    console.error("[Unhandled Promise]", formatUnhandledReason(reason));
    event.preventDefault();
  });

  // Wrap console methods to suppress source map and network resource errors
  const originalError = console.error;
  const originalWarn = console.warn;

  const formatArgs = (args: unknown[]): unknown[] => {
    return args.map((arg) => {
      // Format error objects properly
      if (arg instanceof Error) {
        return `${arg.name}: ${arg.message}${arg.stack ? `\n${arg.stack}` : ""}`;
      }
      // Format plain objects with JSON if possible
      if (arg && typeof arg === "object" && !(arg instanceof Date) && !(arg instanceof RegExp)) {
        try {
          const json = JSON.stringify(arg, null, 2);
          // If it's a short JSON, inline it; otherwise keep formatted
          return json.length > 100 ? `\n${json}` : json;
        } catch {
          // Circular reference or other stringify issue - use toString
          return Object.prototype.toString.call(arg);
        }
      }
      return arg;
    });
  };

  const shouldSuppress = (args: unknown[]): boolean => {
    // Check if first arg is empty object with no descriptive info
    if (args.length > 0 && args[0] && typeof args[0] === "object") {
      const obj = args[0] as Record<string, unknown>;
      if (!obj.message && !obj.msg && !obj.reason && Object.keys(obj).length === 0) {
        return true; // Suppress empty objects
      }
    }

    const message = args
      .map((arg) => {
        if (arg instanceof Error) return arg.message;
        if (typeof arg === "string") return arg;
        if (typeof arg === "object") return String(arg);
        return "";
      })
      .join(" ");

    return (
      message.includes("loader.js.map") ||
      message.includes("Failed to load resource") ||
      message.includes("Source Map loading error") ||
      message.includes("404")
    );
  };

  console.error = function (...args: unknown[]) {
    if (!shouldSuppress(args)) {
      originalError.apply(console, formatArgs(args) as Parameters<typeof originalError>);
    }
  };

  console.warn = function (...args: unknown[]) {
    if (!shouldSuppress(args)) {
      originalWarn.apply(console, formatArgs(args) as Parameters<typeof originalWarn>);
    }
  };
}

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element not found");
}

primeDesktopWorkspaceFromLaunch();
void primeDesktopWorkspaceFromOsLaunch();
installValidationEvidenceCollectors();

// Apply app zoom CSS variables before mounting React to prevent layout shift
// This must happen synchronously before React renders to avoid flickering
try {
  applyInitialZoomCssVariables(window.localStorage, document.documentElement.style);
  applyInitialEditorBaseFontSizeCssVariable();
} catch (error) {
  console.warn("Failed to apply initial zoom or editor base font size:", error);
}

const root = createRoot(rootElement);

const renderApp = () => {
  root.render(
    <ErrorBoundary>
      <React.StrictMode>
        <ThemeProvider>
          <WorkspaceProvider>
            <BrowserRouter>
              <AuthProviderWithHistory>
                <Routes>
                  <Route path="/" element={<Landing />} />
                  <Route path="/docs" element={<Navigate to="/docs/overview" replace />} />
                  <Route path="/docs/:section" element={<Docs />} />
                  <Route path="/playground" element={<App />} />
                </Routes>
              </AuthProviderWithHistory>
            </BrowserRouter>
          </WorkspaceProvider>
        </ThemeProvider>
      </React.StrictMode>
    </ErrorBoundary>,
  );
};

void preloadTauriImports()
  .catch((error) => {
    // Preload is best-effort. Individual callers still use tauriImport() which
    // has retry/fallback logic.
    console.warn("Tauri API preload failed:", error);
  })
  .finally(() => {
    renderApp();
  });
