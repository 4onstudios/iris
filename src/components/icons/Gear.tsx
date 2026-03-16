import React from "react";

/** Simpler gear icon used for config/data files (JSON, YAML).
 *  Distinct from Settings.js which is used in the nav sidebar. */
type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Gear = ({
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
      d="M12 15.5A3.5 3.5 0 018.5 12 3.5 3.5 0 0112 8.5a3.5 3.5 0 013.5 3.5 3.5 3.5 0 01-3.5 3.5zm7.43-2.89c.04-.3.07-.61.07-.93 0-.32-.03-.63-.07-.93l2.03-1.58c.18-.14.23-.41.12-.62l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39 1.01c-.5-.38-1.03-.7-1.62-.94L14.4 2.81A.488.488 0 0013.92 2h-3.84c-.24 0-.45.17-.49.42l-.36 2.54c-.59.24-1.13.57-1.62.94L5.22 4.9c-.22-.08-.47 0-.59.22L2.71 8.44c-.12.22-.07.48.12.62l2.03 1.58c-.04.3-.07.62-.07.93 0 .31.03.63.07.93l-2.03 1.58c-.18.14-.23.41-.12.62l1.92 3.32c.12.22.37.29.59.22l2.39-1.01c.5.38 1.03.7 1.62.94l.36 2.54c.05.25.25.42.49.42h3.84c.24 0 .44-.17.49-.42l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39 1.01c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.48-.12-.62l-2.01-1.58z"
      fill={color}
    />
  </svg>
);

export default Gear;
