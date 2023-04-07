import { useContext, createContext } from "react";

import { useAuth0 } from "@auth0/auth0-react";

export const initialAuthState = {
  isAuthenticated: true,
  isLoading: false,
};

const stub = () => {
  throw new Error("You forgot to wrap your component in <Auth0Provider>.");
};

export const initialContext = {
  ...initialAuthState,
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

export const AuthContext = createContext(initialContext);

const useAuth = (context = AuthContext) => useContext(context);

export default useAuth;
