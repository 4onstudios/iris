import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const AiAgent = ({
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
        d="M12 2C12.5523 2 13 2.44772 13 3V4.25C16.4518 4.63245 19 7.49522 19 11V12H20C21.1046 12 22 12.8954 22 14V17C22 18.1046 21.1046 19 20 19H19.7555C18.9841 20.7816 17.1106 22 15 22H9C6.88939 22 5.01587 20.7816 4.24451 19H4C2.89543 19 2 18.1046 2 17V14C2 12.8954 2.89543 12 4 12H5V11C5 7.49522 7.54823 4.63245 11 4.25V3C11 2.44772 11.4477 2 12 2ZM7 11C7 8.23858 9.23858 6 12 6C14.7614 6 17 8.23858 17 11V12H7V11ZM12 18C10.3431 18 9 16.6569 9 15H15C15 16.6569 13.6569 18 12 18ZM6 14C5.44772 14 5 14.4477 5 15V16C5 16.5523 5.44772 17 6 17C6.55228 17 7 16.5523 7 16V15C7 14.4477 6.55228 14 6 14ZM18 14C17.4477 14 17 14.4477 17 15V16C17 16.5523 17.4477 17 18 17C18.5523 17 19 16.5523 19 16V15C19 14.4477 18.5523 14 18 14Z"
        fill={color}
      />
    </svg>
  );
};

export default AiAgent;
