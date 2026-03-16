import React from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

export function withRouter(Component) {
  function ComponentWithRouterProp(props) {
    let location = useLocation();
    let navigate = useNavigate();
    let params = useParams();

    return <Component {...props} router={{ location, navigate, params }} />;
  }

  return ComponentWithRouterProp;
}

export const getStringPosition = (str, subString, index) => {
  return str.split(subString, index).join(" ").length;
};

export const getCurrentNodeOverflow = (arr, pos) => {
  let acc = 0;
  let index = 0;
  for (let i = 0; i < arr.length; i++) {
    if (acc + arr[i] > pos) {
      break;
    }

    index++;

    acc = acc + arr[i];
  }

  return [index, pos - acc];
};

// https://www.joshwcomeau.com/snippets/react-hooks/use-interval/
export const useInterval = (callback, delay) => {
  const intervalRef = React.useRef(null);
  const savedCallback = React.useRef(callback);

  React.useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  React.useEffect(() => {
    const tick = () => savedCallback.current();
    if (typeof delay === "number") {
      intervalRef.current = window.setInterval(tick, delay);
      return () => window.clearInterval(intervalRef.current);
    }
  }, [delay]);

  return intervalRef;
};
