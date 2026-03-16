import React from "react";
import { Link } from "react-router-dom";
import useAuth from "../auth/useAuth";

import Button from "../components/Button";
import ThemeToggle from "../components/ThemeToggle";
import {
  AiAgent,
  Menu,
  Terminal,
  Settings,
  Search,
  Activity,
} from "../components/icons";

import "../styles/Header.css";

const Header = ({
  isTransparent = false,
  onToggleChatBot = undefined,
  onToggleSidebar = undefined,
  onToggleObservability = undefined,
  onToggleTerminal = undefined,
  onToggleSettings = undefined,
}) => {
  const { isAuthenticated, loginWithRedirect, logout } = useAuth();

  const onLogout = () => {
    logout({ returnTo: window.location.origin });
  };

  const onLogin = () => {
    loginWithRedirect({
      screen_hint: "signup",
      appState: {
        returnTo: window.location.pathname,
      },
    });
  };

  return (
    <div className={isTransparent ? "header transparent" : "header"}>
      <div className="header-left">
        {onToggleSidebar && (
          <button
            className="toggle-sidebar-btn"
            onClick={onToggleSidebar}
            title="Toggle Sidebar (⌘B / Ctrl+B)"
          >
            <Menu width={20} height={20} />
          </button>
        )}
        <div className="logo">
          <Link to="/">
            <img src="./images/logo.png" />
          </Link>
        </div>
      </div>

      <div className="buttons">
        <div className="linkButtons">
          <ThemeToggle />
          {onToggleSettings && (
            <button
              className="settings-toggle-btn"
              onClick={onToggleSettings}
              title="Settings (⌘, / Ctrl+,)"
            >
              <Settings width={18} height={18} />
            </button>
          )}
          {onToggleTerminal && (
            <button
              className="terminal-toggle-btn"
              onClick={onToggleTerminal}
              title="Toggle Terminal (⌘` / Ctrl+`)"
            >
              <Terminal width={18} height={18} />
            </button>
          )}
          {onToggleObservability && (
            <button
              className="observability-toggle-btn"
              onClick={onToggleObservability}
              title="Observability Dashboard (⌘K / Ctrl+K)"
            >
              <Search width={16} height={16} />
            </button>
          )}
        </div>
        {onToggleChatBot && (
          <div
            className="code-agent-btn"
            onClick={onToggleChatBot}
            title="Toggle AI Assistant (⌘J / Ctrl+J)"
          >
            <AiAgent />
          </div>
        )}
        <div className="ctaButtons">
          {isAuthenticated ? (
            <Button isPrimary onClick={onLogout}>
              Logout
            </Button>
          ) : (
            <>
              <Button id="signUpButton" isPrimary onClick={onLogin}>
                Sign up
              </Button>
              <Button isPrimary={false} onClick={onLogin}>
                Log in
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="compactButtons">
        {isAuthenticated ? (
          <Button isPrimary onClick={onLogout}>
            Logout
          </Button>
        ) : (
          <Button isPrimary={false} onClick={onLogin}>
            Log in
          </Button>
        )}
      </div>
    </div>
  );
};

export default Header;
