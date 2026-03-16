import React, { Component } from "react";
import { Exit } from "./icons";
import { IconButton } from "./Button";
import { motion } from "framer-motion";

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
      <motion.div
        initial={{ translateY: 50, opacity: 0.0 }}
        animate={{ translateY: 0, opacity: 1.0 }}
        transition={{ duration: 0.5, delay: 0.5 }}
        id="alert"
      >
        <span>{children}</span>
        <div>
          <IconButton id="exitButton" onClick={onClose}>
            <Exit className="svg-color-fill-primary" />
          </IconButton>
        </div>
      </motion.div>
    );
  }
}
