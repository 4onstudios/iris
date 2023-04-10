import { useContext, createContext } from "react";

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
