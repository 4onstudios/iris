import React from "react";

export type LayoutMenuProps = React.SVGProps<SVGSVGElement>;

const LayoutMenu = ({ className = "", ...props }: LayoutMenuProps) => {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M9 10v11H5c-1.05436 0-1.91817-.81585-1.99451-1.85073L3 19v-9h6Zm12 0v9c0 1.05439-.81585 1.91817-1.85073 1.99451L19 21h-8v-11h10ZM19 3c1.1046 0 2 .89543 2 2v3H3V5c0-1.10457.89543-2 2-2h14Z"
        fill="currentColor"
      />
    </svg>
  );
};

export default LayoutMenu;
