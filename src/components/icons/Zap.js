import React from "react";

const Zap = ({
  className = "",
  width = 24,
  height = 24,
  color = "currentColor",
  ...props
}) => (
  <svg
    className={className}
    width={width}
    height={height}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M7 2v11h3v9l7-12h-4l4-8z"
      fill={color}
    />
  </svg>
);

export default Zap;
