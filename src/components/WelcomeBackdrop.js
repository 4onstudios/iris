import React from "react";
import { AiAgent } from "./icons";
import "../styles/WelcomeBackdrop.css";

const WelcomeBackdrop = () => {
  return (
    <div className="welcome-backdrop">
      <div className="welcome-content">
        <div className="welcome-icon-container">
          <AiAgent className="welcome-ai-icon" width={64} height={64} />
        </div>

        <div className="welcome-text">
          <h2>AI Assistant</h2>
          <p>Ready to help you code</p>
        </div>

        <div className="welcome-features">
          <div className="feature">
            <span className="feature-icon">🐛</span>
            <span className="feature-text">Debug your code</span>
          </div>
          <div className="feature">
            <span className="feature-icon">💡</span>
            <span className="feature-text">Get suggestions</span>
          </div>
          <div className="feature">
            <span className="feature-icon">⚡</span>
            <span className="feature-text">Optimize performance</span>
          </div>
        </div>

        <div className="welcome-hint">
          <p>Paste your code on the left and ask a question to get started</p>
        </div>
      </div>
    </div>
  );
};

export default WelcomeBackdrop;
