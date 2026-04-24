import React, { Component } from "react";

import Button from "../components/Button";
import { withRouter } from "../library/utilities";

import "../styles/RateLimitMessage.css";

type RateLimitMessageProps = {
  className?: string;
  router: {
    // eslint-disable-next-line no-unused-vars
    navigate: (path: string) => void;
  };
};

class RateLimitMessage extends Component<RateLimitMessageProps> {
  render() {
    const { className } = this.props;
    const { navigate } = this.props.router;

    return (
      <div className={`rateLimitMessage ${className ?? ""}`}>
        <span>
          Out of requests! <span>Upgrade to unlimited for $5/month.</span>
        </span>
        <Button
          className="rateLimitButton"
          isPrimary
          onClick={() => {
            navigate("/subscription");
          }}
        >
          Upgrade
        </Button>
      </div>
    );
  }
}

export default withRouter(RateLimitMessage);
