import React from "react";
import { AuthContext } from "./useAuth";

/**
 * Components wrapped in `withAuth` will have an additional `auth` prop
 */
const withAuth = (Component, context = AuthContext) => {
  return function _WithAuth(props) {
    return (
      <context.Consumer>
        {(auth) => <Component {...props} auth={auth} />}
      </context.Consumer>
    );
  };
};

export default withAuth;
