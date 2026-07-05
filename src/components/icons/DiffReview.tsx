import React from "react";

type DiffReviewProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const DiffReview = ({
  className = "",
  width = 12,
  height = 12,
  color = "currentColor",
  ...props
}: DiffReviewProps) => {
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d="M1.5 8s2.25-4 6.5-4 6.5 4 6.5 4-2.25 4-6.5 4-6.5-4-6.5-4z" stroke={color} strokeWidth="1.2" />
      <circle cx="8" cy="8" r="2" fill={color} />
    </svg>
  );
};

export default DiffReview;
