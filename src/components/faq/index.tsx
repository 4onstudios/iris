import { useState } from "react";
import "../../styles/FaqSection.css";
import { FAQ_ITEMS } from "./faqData";
import FaqFilters from "./FaqFilters";
import FaqItem from "./FaqItem";
import type { FaqFilter } from "./types";

export default function FaqSection() {
  const [openIndices, setOpenIndices] = useState<Set<number>>(() => new Set());
  const [activeFilter, setActiveFilter] = useState<FaqFilter>("all");

  const visibleItems = FAQ_ITEMS.filter(
    (item) => activeFilter === "all" || item.cat === activeFilter,
  );

  const toggle = (index: number) => {
    setOpenIndices((previous) => {
      const next = new Set(previous);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const setFilter = (filter: FaqFilter) => {
    setActiveFilter(filter);
    setOpenIndices(new Set());
  };

  return (
    <section id="faqSection">
      <div className="faq-header">
        <div className="faq-header-left">
          <p className="section-label">FAQ</p>
          <h2 className="section-title">
            Common questions,<br />straight answers.
          </h2>
        </div>
        <div className="faq-header-right">
          Can't find what you're looking for?<br />
          <a href="/docs">Browse the full docs →</a>
        </div>
      </div>

      <FaqFilters activeFilter={activeFilter} onFilterChange={setFilter} />

      <div className="faq-list">
        {visibleItems.map((item, index) => (
          <FaqItem
            key={item.num}
            item={item}
            isOpen={openIndices.has(index)}
            onToggle={() => toggle(index)}
          />
        ))}
      </div>

      <div className="faq-footer">
        <div className="faq-footer-text">
          Still have questions? <strong>We're happy to help.</strong>
        </div>
        <a href="/contact" className="faq-footer-btn">Contact support →</a>
      </div>
    </section>
  );
}
