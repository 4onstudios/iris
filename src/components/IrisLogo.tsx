import React from "react";

const IrisLogo = (props: React.SVGProps<SVGSVGElement>) => {
  return (
    <svg
      {...props}
      viewBox="0 0 1024 1024"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M512 186L764 316V508C764 672 662 816 512 892C362 816 260 672 260 508V316L512 186Z"
        stroke="currentColor"
        strokeWidth="34"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M511 348C605 348 682 425 682 519M511 348C417 348 340 425 340 519M511 348V325M682 519H705M340 519H317M511 690C417 690 340 613 340 519M511 690C605 690 682 613 682 519M511 690V713"
        stroke="currentColor"
        strokeWidth="34"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M450 490L402 538L450 586"
        stroke="currentColor"
        strokeWidth="26"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M527 466L496 610" stroke="currentColor" strokeWidth="26" strokeLinecap="round" />
      <path
        d="M574 490L622 538L574 586"
        stroke="currentColor"
        strokeWidth="26"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export default IrisLogo;
