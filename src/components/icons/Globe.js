import React from "react";

const Globe = ({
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
    <circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.5" />
    <line x1="2" y1="12" x2="22" y2="12" stroke={color} strokeWidth="1.5" />
    <path
      d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"
      stroke={color}
      strokeWidth="1.5"
    />
  </svg>
);

export default Globe;
