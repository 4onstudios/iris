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
  // eslint-disable-next-line no-unused-vars
  buildAuthorizeUrl: (...args: unknown[]) => unknown;
  // eslint-disable-next-line no-unused-vars
  buildLogoutUrl: (...args: unknown[]) => unknown;
  // eslint-disable-next-line no-unused-vars
  getAccessTokenSilently: (...args: unknown[]) => Promise<string>;
  // eslint-disable-next-line no-unused-vars
  getAccessTokenWithPopup: (...args: unknown[]) => unknown;
  // eslint-disable-next-line no-unused-vars
  getIdTokenClaims: (...args: unknown[]) => unknown;
  // eslint-disable-next-line no-unused-vars
  loginWithRedirect: (options?: RedirectOptions) => unknown;
  // eslint-disable-next-line no-unused-vars
  loginWithPopup: (...args: unknown[]) => unknown;
  // eslint-disable-next-line no-unused-vars
  logout: (options?: LogoutOptions) => unknown;
  // eslint-disable-next-line no-unused-vars
  handleRedirectCallback: (...args: unknown[]) => unknown;
};

export const initialAuthState = {
  isAuthenticated: true,
  isLoading: false,
};

const stub = (...args: unknown[]) => {
  void args;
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
