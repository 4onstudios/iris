import React, { Component } from "react";

import Spinner from "./Spinner";

import "../styles/Button.css";

type ButtonProps = {
  id?: string;
  className?: string;
  isPrimary?: boolean;
  isLoading?: boolean;
  isDisabled?: boolean;
  onClick?: () => void;
  children?: React.ReactNode;
};

export default class Button extends Component<ButtonProps> {
  static defaultProps: Required<
    Pick<
      ButtonProps,
      "className" | "isPrimary" | "isLoading" | "isDisabled" | "onClick"
    >
  > &
    Pick<ButtonProps, "id"> = {
      id: undefined,
      className: "",
      isPrimary: false,
      isLoading: false,
      isDisabled: false,
      onClick: () => { },
    };

  constructor(props: ButtonProps) {
    super(props);

    this.onClickButton = this.onClickButton.bind(this);
  }

  onClickButton() {
    const { isLoading, isDisabled, onClick } = this.props;

    if (isLoading || isDisabled) {
      return null;
    }

    return onClick();
  }

  render() {
    const { id, className, isPrimary, children, isLoading, isDisabled } =
      this.props;

    return (
      <div
        id={id}
        className={`${className} 
          ${isPrimary ? "primaryButton" : "secondaryButton"
          } ${isDisabled ? "disabled" : ""}`}
        onClick={this.onClickButton}
      >
        {isLoading ? <Spinner /> : children}
      </div>
    );
  }
}

export class IconButton extends Button {
  render() {
    const { id, className, children, isLoading, isDisabled } = this.props;

    return (
      <div
        id={id}
        className={`${className} ${isDisabled ? "disabled" : ""}`}
        onClick={this.onClickButton}
      >
        {isLoading ? <Spinner /> : children}
      </div>
    );
  }
}
