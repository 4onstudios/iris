import React from "react";
import { AiAgent } from "./icons";
import { ICON_SIZE } from "../library/iconSizes";
import "../styles/WelcomeBackdrop.css";

const WelcomeBackdrop = () => {
  return (
    <div className="welcome-backdrop">
      <div className="welcome-content">
        <div className="welcome-icon">
          <AiAgent
            className="welcome-ai-icon"
            width={ICON_SIZE.hero}
            height={ICON_SIZE.hero}
          />
        </div>

        <h1 className="welcome-heading">Build with Agent</h1>

        <p className="welcome-disclaimer">AI responses may be inaccurate.</p>

        <a href="#" className="welcome-link">
          Generate Agent Instructions to onboard AI onto your codebase.
        </a>
      </div>
    </div>
  );
};

export default WelcomeBackdrop;
