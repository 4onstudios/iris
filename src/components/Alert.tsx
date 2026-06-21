import React, { Component } from "react";
import { Exit } from "./icons";
import { IconButton } from "./Button";

import "../styles/Alert.css";

type AlertProps = {
  onClose?: () => void;
  children?: React.ReactNode;
};

export default class Alert extends Component<AlertProps> {
  static defaultProps: Required<Pick<AlertProps, "onClose">> = {
    onClose: () => {},
  };

  render() {
    const { onClose, children } = this.props;

    return (
      <div id="alert" className="alert-enter">
        <span>{children}</span>
        <div>
          <IconButton id="exitButton" onClick={onClose}>
            <Exit className="svg-color-fill-primary" />
          </IconButton>
        </div>
      </div>
    );
  }
}
