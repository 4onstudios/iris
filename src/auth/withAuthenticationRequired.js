import React, { useEffect } from "react";
import useAuth from "./useAuth";
import { AuthContext } from "./useAuth";

const defaultOnRedirecting = () => <></>;

const defaultReturnTo = () =>
  `${window.location.pathname}${window.location.search}`;

const withAuthenticationRequired = (Component, options = {}) => {
  const {
    returnTo = defaultReturnTo,
    onRedirecting = defaultOnRedirecting,
    loginOptions,
    context = AuthContext,
  } = options;

  return function WithAuthenticationRequired(props) {
    const { isAuthenticated, isLoading, loginWithRedirect } = useAuth(context);

    useEffect(() => {
      if (isLoading || isAuthenticated) {
        return;
      }
      const opts = {
        ...loginOptions,
        appState: {
          ...(loginOptions && loginOptions.appState),
          returnTo: typeof returnTo === "function" ? returnTo() : returnTo,
        },
      };
      (async () => {
        await loginWithRedirect(opts);
      })();
    }, [isLoading, isAuthenticated, loginWithRedirect, loginOptions, returnTo]);

    return isAuthenticated ? <Component {...props} /> : onRedirecting();
  };
};

export default withAuthenticationRequired;
