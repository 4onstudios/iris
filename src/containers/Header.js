import React from "react";
import { Link } from "react-router-dom";
import useAuth from "../auth/useAuth";

import Button from "../components/Button";
import ThemeToggle from "../components/ThemeToggle";
import { AiAgent, Menu, Terminal } from "../components/icons";

import "../styles/Header.css";

const Header = ({
  isTransparent,
  onToggleChatBot,
  onToggleSidebar,
  onToggleObservability,
  onToggleTerminal,
}) => {
  const { isAuthenticated, loginWithRedirect, logout } = useAuth();

  const onLogout = () => {
    logout({ returnTo: window.location.origin });
  };
  const onLogIn = () => {
    loginWithRedirect({
      screen_hint: "signup",
      appState: {
        returnTo: window.location.pathname,
      },
    });
  };
  const onSignUp = () => {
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
        {/* <p className="head-links">File</p>
        <p className="head-links">Edit</p>
        <p className="head-links">Selection</p>
        <p className="head-links">View</p>
        <p className="head-links">Go</p>
        <p className="head-links">Run</p> */}
      </div>

      <div className="buttons">
        <div className="linkButtons">
          <ThemeToggle />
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
              🔍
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
              <Button id="signUpButton" isPrimary onClick={onSignUp}>
                Sign up
              </Button>
              <Button isPrimary={false} onClick={onLogIn}>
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
          <>
            <Button isPrimary={false} onClick={onLogIn}>
              Log in
            </Button>
          </>
        )}
      </div>
    </div>
  );
};

export default Header;
