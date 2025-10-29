import React from "react";

const Folder = ({
  className = "",
  width = 24,
  height = 24,
  color = "currentColor",
  ...props
}) => {
  return (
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
        d="M1.5 3L0 4.5V18.5L1.5 20H22.5L24 18.5V7.5L22.5 6H12.8L11 4.2L10.2 3H1.5ZM2 5H9.8L11.6 6.8L12.4 8H22V18H2V5Z"
        fill={color}
      />
    </svg>
  );
};

export default Folder;
