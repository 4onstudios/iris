import React from "react";
import "../styles/WelcomeBackdrop.css";
import IrisLogo from "./IrisLogo";

const WelcomeBackdrop = () => {
  return (
    <div className="welcome-backdrop">
      <div className="welcome-content">
        <div className="welcome-icon">
          <IrisLogo
            className="welcome-ai-icon"
            aria-label="Iris app icon"
            role="img"
          />
        </div>

        <h1 className="welcome-heading">Build with Airis</h1>

        <p className="welcome-disclaimer">AI responses may be inaccurate.</p>

      </div>
    </div>
  );
};

export default WelcomeBackdrop;
