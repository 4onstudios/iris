import type { FaqItem as FaqItemData } from "./types";

type FaqItemProps = {
  item: FaqItemData;
  isOpen: boolean;
  onToggle: () => void;
};

export default function FaqItem({ item, isOpen, onToggle }: FaqItemProps) {
  return (
    <div className={`faq-item${isOpen ? " open" : ""}`}>
      <div className="faq-q" onClick={onToggle}>
        <div className="faq-q-left">
          <span className="faq-num">{item.num}</span>
          <span className="faq-question">
            {item.question}
            <span className="faq-tag">{item.cat.toUpperCase()}</span>
          </span>
        </div>
        <span className={`faq-toggle-icon${isOpen ? " open" : ""}`} aria-hidden="true">
          <span className="faq-toggle-bar faq-toggle-bar--v" />
          <span className="faq-toggle-bar faq-toggle-bar--h" />
        </span>
      </div>
      {isOpen && (
        <div className="faq-a">
          <div className="faq-a-inner">{item.answer}</div>
        </div>
      )}
    </div>
  );
}
