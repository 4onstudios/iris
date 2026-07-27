import React from "react";

export type LayoutPrimarySidebarProps = React.SVGProps<SVGSVGElement>;

const LayoutPrimarySidebar = ({
  className = "",
  ...props
}: LayoutPrimarySidebarProps) => {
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
        width="6"
        height="16"
        rx="2"
        fill="currentColor"
        fillOpacity="0.35"
      />
      <rect
        x="11"
        y="4"
        width="10"
        height="16"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.75"
      />
    </svg>
  );
};

export default LayoutPrimarySidebar;
