import React from "react";
import ReactDOM from "react-dom";
import { BrowserRouter, Routes, Route } from "react-router-dom";

import "./index.css";

import AuthProviderWithHistory from "./auth/AuthProviderWithHistory";
import { ThemeProvider } from "./contexts/ThemeContext";
import Landing from "./routes/Landing";
import App from "./routes/App";

ReactDOM.render(
  <React.StrictMode>
    <ThemeProvider>
      <BrowserRouter>
        <AuthProviderWithHistory>
          <Routes>
            {/* <Route path="/" exact element={<Landing />} /> */}
            <Route path="/" element={<App />} />
          </Routes>
        </AuthProviderWithHistory>
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>,
  document.getElementById("root")
);
