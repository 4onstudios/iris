import React from "react";
import ReactDOM from "react-dom";
import { BrowserRouter, Routes, Route } from "react-router-dom";

import "./index.css";

import AuthProviderWithHistory from "./auth/AuthProviderWithHistory";
import { ThemeProvider } from "./contexts/ThemeContext";
import { WorkspaceProvider } from "./contexts/WorkspaceContext";
import Landing from "./routes/Landing";
import App from "./routes/App";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element not found");
}

ReactDOM.render(
  <React.StrictMode>
    <ThemeProvider>
      <WorkspaceProvider>
        <BrowserRouter>
          <AuthProviderWithHistory>
            <Routes>
              {/* <Route path="/" exact element={<Landing />} /> */}
              <Route path="/" element={<App />} />
            </Routes>
          </AuthProviderWithHistory>
        </BrowserRouter>
      </WorkspaceProvider>
    </ThemeProvider>
  </React.StrictMode>,
  rootElement
);
