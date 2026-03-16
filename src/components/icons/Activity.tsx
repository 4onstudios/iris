import React from "react";

type ActivityProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  size?: number | string;
};

const Activity = ({ className = "", size = 24, ...props }: ActivityProps) => {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
    </svg>
  );
};

export default Activity;
