import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { AuthContext, initialContext } from "./useAuth";
import type { RedirectOptions } from "./useAuth";

type AuthUser = {
  email: string;
  isAuthenticated: boolean;
};

type RedirectAppState = {
  returnTo?: string;
};

type AuthAuthorizationParams = {
  redirect_uri?: string;
  [key: string]: unknown;
};

type AuthProviderProps = {
  children?: React.ReactNode;
  onRedirectCallback?: (appState?: RedirectAppState) => void;
  authorizationParams?: AuthAuthorizationParams;
};

const defaultOnRedirectCallback = (appState?: RedirectAppState) => {
  window.history.replaceState(
    {},
    document.title,
    appState?.returnTo || window.location.pathname
  );
};

const getReturnToFromRedirectUri = (redirectUri?: string) => {
  if (!redirectUri) {
    return undefined;
  }

  try {
    const resolved = new URL(redirectUri, window.location.origin);
    return `${resolved.pathname}${resolved.search}`;
  } catch {
    return undefined;
  }
};

const AuthProvider = ({
  children,
  onRedirectCallback = defaultOnRedirectCallback,
  authorizationParams,
}: AuthProviderProps) => {
  const [isAuthenticated, setIsAuthenticated] = useState(true);
  const [user, setUser] = useState<AuthUser | null>({
    email: "4onstudios@gmail.com",
    isAuthenticated: true,
  });

  useEffect(() => {
    if (user?.isAuthenticated) {
      setIsAuthenticated(true);
      // Do NOT call setUser(user) here — user is already set and doing so
      // creates an infinite loop (new object ref → effect fires → new object ref → …)
    }
  }, [user?.isAuthenticated]);

  const handleLogin = useCallback(async (options?: RedirectOptions) => {
    // Perform authentication logic here, e.g. call an API to verify user credentials
    // If successful, set isAuthenticated to true and setUser with the authenticated user data
    setIsAuthenticated(true);
    setUser({ email: "4onstudios@gmail.com", isAuthenticated: true });

    const returnToFromAuthParams = getReturnToFromRedirectUri(
      authorizationParams?.redirect_uri,
    );
    onRedirectCallback(
      options?.appState ??
        (returnToFromAuthParams
          ? { returnTo: returnToFromAuthParams }
          : undefined),
    );
  }, [authorizationParams?.redirect_uri, onRedirectCallback]);

  const handleLogout = useCallback(() => {
    // Perform logout logic here, e.g. remove tokens from local storage

    setIsAuthenticated(false);
    setUser(null);
  }, []);

  // Memoized so context consumers (e.g. the memoized ChatBot via withAuth)
  // keep a stable reference unless auth state actually changes.
  const value = useMemo(
    () => ({
      ...initialContext,
      isAuthenticated,
      user: user || undefined,
      loginWithRedirect: handleLogin,
      logout: handleLogout,
    }),
    [isAuthenticated, user, handleLogin, handleLogout],
  );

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
