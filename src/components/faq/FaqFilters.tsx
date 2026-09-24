import { FAQ_CATEGORIES } from "./faqData";
import type { FaqFilter } from "./types";

type FaqFiltersProps = {
  activeFilter: FaqFilter;
  onFilterChange: (filter: FaqFilter) => void;
};

export default function FaqFilters({ activeFilter, onFilterChange }: FaqFiltersProps) {
  return (
    <div className="faq-cats">
      {FAQ_CATEGORIES.map(({ key, label }) => (
        <button
          key={key}
          className={`cat-btn${activeFilter === key ? " active" : ""}`}
          onClick={() => onFilterChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
