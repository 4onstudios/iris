import React, { createContext, useState, useEffect, useContext } from "react";
import { useNavigate } from "react-router-dom";

const AuthContext = createContext();

const defaultOnRedirectCallback = (appState) => {
  window.history.replaceState(
    {},
    document.title,
    appState?.returnTo || window.location.pathname
  );
};

export const useAuth = () => {
  return useContext(AuthContext);
};

const AuthProvider = ({
  children,
  onRedirectCallback = defaultOnRedirectCallback,
  authorizationParams,
}) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState({
    email: "4onstudios@gmail.com",
    isAuthenticated: true,
  });

  useEffect(() => {
    // Check if the user is already authenticated
    // Implement your logic to check the user's authentication status here

    // If the user is authenticated, set isAuthenticated to true and setUser with the authenticated user data
    if (user?.isAuthenticated) {
      setIsAuthenticated(true);
      setUser(user);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && user) {
      // Call the onRedirectCallback function with the authenticated user data
      const appState = {};
      onRedirectCallback(appState, user);
    }
  }, [isAuthenticated, user, onRedirectCallback, authorizationParams, history]);

  const handleLogin = async (credentials) => {
    // Perform authentication logic here, e.g. call an API to verify user credentials
    // If successful, set isAuthenticated to true and setUser with the authenticated user data
    setIsAuthenticated(true);
    setUser({ email: "4onstudios@gmail.com", isAuthenticated: true });
  };

  const handleLogout = () => {
    // Perform logout logic here, e.g. remove tokens from local storage

    setIsAuthenticated(false);
    setUser(null);
  };

  const value = {
    isAuthenticated,
    user,
    handleLogin,
    handleLogout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

const AuthProviderWithHistory = ({ children }) => {
  const navigate = useNavigate();

  const onRedirectCallback = (appState) => {
    navigate(appState?.returnTo || window.location.pathname);
  };

  return (
    <AuthProvider
      onRedirectCallback={onRedirectCallback}
      authorizationParams={{
        redirect_uri: window.location.origin,
      }}
    >
      {children}
    </AuthProvider>
  );
};

export default AuthProviderWithHistory;
