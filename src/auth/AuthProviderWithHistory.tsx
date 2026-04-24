import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { AuthContext, initialContext } from "./useAuth";

type AuthUser = {
  email: string;
  isAuthenticated: boolean;
};

type RedirectAppState = {
  returnTo?: string;
};

const defaultOnRedirectCallback = (appState?: RedirectAppState) => {
  window.history.replaceState(
    {},
    document.title,
    appState?.returnTo || window.location.pathname
  );
};

const AuthProvider = ({
  children,
  onRedirectCallback = defaultOnRedirectCallback,
  authorizationParams,
}) => {
  const [isAuthenticated, setIsAuthenticated] = useState(true);
  const [user, setUser] = useState<AuthUser | null>({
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
  }, [user]);

  useEffect(() => {
    if (isAuthenticated && user) {
      // Call the onRedirectCallback function with the authenticated user data
      const appState: RedirectAppState = {};
      onRedirectCallback(appState);
    }
  }, [isAuthenticated, user, onRedirectCallback, authorizationParams]);

  const handleLogin = async (credentials?: unknown) => {
    void credentials;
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
    ...initialContext,
    isAuthenticated,
    user: user || undefined,
    loginWithRedirect: handleLogin,
    logout: handleLogout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

const AuthProviderWithHistory = ({ children }: { children?: React.ReactNode }) => {
  const navigate = useNavigate();

  const onRedirectCallback = (appState?: RedirectAppState) => {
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
