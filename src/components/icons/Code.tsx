import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Code = ({
  className = "",
  width = 24,
  height = 24,
  color = "currentColor",
  ...props
}: IconProps) => (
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
      d="M8.7 15.9 4.8 12l3.9-3.9c.39-.39.39-1.01 0-1.4-.39-.39-1.01-.39-1.4 0L2.71 11.29c-.39.39-.39 1.02 0 1.41L7.3 17.3c.39.39 1.01.39 1.4 0 .39-.39.39-1.01 0-1.4zm6.6 0 3.9-3.9-3.9-3.9c-.39-.39-.39-1.01 0-1.4.39-.39 1.01-.39 1.4 0l4.59 4.59c.39.39.39 1.02 0 1.41L16.7 17.3c-.39.39-1.01.39-1.4 0-.39-.39-.39-1.01 0-1.4z"
      fill={color}
    />
  </svg>
);

export default Code;
