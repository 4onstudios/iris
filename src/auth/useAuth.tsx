import { useContext, createContext } from "react";

type RedirectOptions = {
  screen_hint?: string;
  appState?: {
    returnTo?: string;
  };
  [key: string]: unknown;
};

type LogoutOptions = {
  returnTo?: string;
};

type AuthContextValue = {
  isAuthenticated: boolean;
  isLoading: boolean;
  user?: {
    sub?: string;
    [key: string]: unknown;
  };
  buildAuthorizeUrl: (...args: unknown[]) => unknown;
  buildLogoutUrl: (...args: unknown[]) => unknown;
  getAccessTokenSilently: (...args: unknown[]) => Promise<string>;
  getAccessTokenWithPopup: (...args: unknown[]) => unknown;
  getIdTokenClaims: (...args: unknown[]) => unknown;
  loginWithRedirect: (options?: RedirectOptions) => unknown;
  loginWithPopup: (...args: unknown[]) => unknown;
  logout: (options?: LogoutOptions) => unknown;
  handleRedirectCallback: (...args: unknown[]) => unknown;
};

export const initialAuthState = {
  isAuthenticated: true,
  isLoading: false,
};

const stub = (..._args: unknown[]) => {
  throw new Error("You forgot to wrap your component in <AuthProvider>.");
};

export const initialContext: AuthContextValue = {
  ...initialAuthState,
  user: undefined,
  buildAuthorizeUrl: stub,
  buildLogoutUrl: stub,
  getAccessTokenSilently: stub,
  getAccessTokenWithPopup: stub,
  getIdTokenClaims: stub,
  loginWithRedirect: stub,
  loginWithPopup: stub,
  logout: stub,
  handleRedirectCallback: stub,
};

export type { AuthContextValue, RedirectOptions, LogoutOptions };

export const AuthContext = createContext(initialContext);

const useAuth = (context = AuthContext) => useContext(context);

export default useAuth;
