import React, { useEffect } from "react";
import useAuth from "./useAuth";
import { AuthContext } from "./useAuth";
import type { RedirectOptions } from "./useAuth";

const defaultOnRedirecting = () => <></>;

const defaultReturnTo = () =>
  `${window.location.pathname}${window.location.search}`;

type AuthenticationRequiredOptions = {
  returnTo?: string | (() => string);
  onRedirecting?: () => React.ReactElement | null;
  loginOptions?: RedirectOptions;
  context?: typeof AuthContext;
};

const withAuthenticationRequired = (
  Component: React.ComponentType<any>,
  options: AuthenticationRequiredOptions = {},
) => {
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
