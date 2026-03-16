import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Files = ({
  className = "",
  width = 24,
  height = 24,
  color = "currentColor",
  ...props
}: IconProps) => {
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
        d="M17.5 0H8.5L7 1.5V6H2.5L1 7.5V22.5699L2.5 24H14.5L16 22.5699V18H20.5L22 16.5V4.5L17.5 0ZM17.5 2.12V4.5H19.88L17.5 2.12ZM20.5 16H16V7.5L14.5 6H8V2H16V6H20V16H20.5ZM14.5 22.5H2.5V7.5H14.5V22.5Z"
        fill={color}
      />
    </svg>
  );
};

export default Files;
