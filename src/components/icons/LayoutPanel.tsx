import React from "react";

export type LayoutPanelProps = React.SVGProps<SVGSVGElement>;

const LayoutPanel = ({ className = "", ...props }: LayoutPanelProps) => {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <rect
        x="3"
        y="4"
        width="18"
        height="10"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <rect
        x="3"
        y="15.5"
        width="18"
        height="4.5"
        rx="2"
        fill="currentColor"
        fillOpacity="0.35"
      />
    </svg>
  );
};

export default LayoutPanel;
