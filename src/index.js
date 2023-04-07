import React from "react";
import ReactDOM from "react-dom";
import { BrowserRouter, Routes, Route } from "react-router-dom";

import "./index.css";

import AuthProviderWithHistory from "./auth/AuthProviderWithHistory";
import Landing from "./routes/Landing";
import App from "./routes/App";
import Subscription from "./routes/Subscription";

ReactDOM.render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProviderWithHistory>
        <Routes>
          {/* <Route path="/" exact element={<Landing />} /> */}
          <Route path="/" element={<App />} />
          <Route path="/subscription" element={<Subscription />} />
        </Routes>
      </AuthProviderWithHistory>
    </BrowserRouter>
  </React.StrictMode>,
  document.getElementById("root")
);
