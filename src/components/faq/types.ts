import type React from "react";

export type FaqCategory = "privacy" | "billing" | "features" | "enterprise";

export type FaqFilter = FaqCategory | "all";

export type FaqItem = {
  num: string;
  question: string;
  answer: React.ReactNode;
  cat: FaqCategory;
};

export type FaqCategoryOption = {
  key: FaqFilter;
  label: string;
};
