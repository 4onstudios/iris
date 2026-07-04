

import React, { Component } from "react";
import "../styles/FaqSection.css";

type FaqItem = {
  num: string;
  question: string;
  answer: React.ReactNode;
  cat: "privacy" | "billing" | "features" | "enterprise";
};

type FaqState = {
  openIndices: Set<number>;
  activeFilter: string;
};

const FAQ_ITEMS: FaqItem[] = [
  {
    num: "01",
    question: "Does AIRIS send my code to external servers?",
    cat: "privacy",
    answer: (
      <>
        No. AIRIS operates in local-first mode by default — your code never leaves your machine
        unless you explicitly configure a remote model endpoint. When you bring your own keys (BYOK),
        requests go directly from your editor to the model provider, with no AIRIS proxy in between.
      </>
    ),
  },
  {
    num: "02",
    question: "What is BYOK and how do I set it up?",
    cat: "features",
    answer: (
      <>
        BYOK (Bring Your Own Keys) lets you connect your own API keys from providers like OpenAI,
        Anthropic, or any OpenAI-compatible endpoint. Add them once in{" "}
        <code>Settings → Models → API Keys</code>. AIRIS stores them encrypted in your local vault —
        never on our servers.
      </>
    ),
  },
  {
    num: "03",
    question: "Can I switch plans or cancel anytime?",
    cat: "billing",
    answer: (
      <>
        Yes — you can upgrade, downgrade, or cancel your subscription at any time from your account
        settings. Cancellations take effect at the end of the current billing period. There are no
        long-term contracts or cancellation fees.
      </>
    ),
  },
  {
    num: "04",
    question: "Which languages and frameworks does AIRIS support?",
    cat: "features",
    answer: (
      <>
        AIRIS supports all major languages including TypeScript, JavaScript, Python, Rust, Go, Java,
        C/C++, and more. Framework-aware context (React, Next.js, FastAPI, etc.) is built into the
        agent layer so completions and fixes are idiomatic to your stack.
      </>
    ),
  },
  {
    num: "05",
    question: "Is there an enterprise or self-hosted option?",
    cat: "enterprise",
    answer: (
      <>
        Yes. The Power plan includes on-site code execution, and we offer a fully self-hosted
        deployment for enterprise teams that need air-gapped environments, SSO, audit logs, and
        custom data residency. <a href="/contact">Contact our sales team</a> to discuss requirements.
      </>
    ),
  },
  {
    num: "06",
    question: "Is AIRIS used to train AI models on my code?",
    cat: "privacy",
    answer: (
      <>
        Never. Your code is not used to train any model, and we don't share it with third parties.
        In local-first and BYOK modes, AIRIS never even sees the content of your prompts — they go
        directly to your configured model provider.
      </>
    ),
  },
  {
    num: "07",
    question: 'What counts as a "completion" on the Free plan?',
    cat: "billing",
    answer: (
      <>
        A completion is any single AI-generated response — whether that's an inline code suggestion,
        a chat reply, or an agent action. The 50/day free limit resets at midnight UTC. Upgrading to
        Unlimited removes all daily caps.
      </>
    ),
  },
];

const CATS = [
  { key: "all", label: "ALL" },
  { key: "privacy", label: "PRIVACY" },
  { key: "billing", label: "BILLING" },
  { key: "features", label: "FEATURES" },
  { key: "enterprise", label: "ENTERPRISE" },
];

class FaqSection extends Component<{}, FaqState> {
  constructor(props: {}) {
    super(props);
    this.state = { openIndices: new Set(), activeFilter: "all" };
  }

  toggle(index: number) {
    this.setState((prev) => {
      const next = new Set(prev.openIndices);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return { openIndices: next };
    });
  }

  setFilter(cat: string) {
    this.setState({ activeFilter: cat, openIndices: new Set() });
  }

  render() {
    const { openIndices, activeFilter } = this.state;
    const visible = FAQ_ITEMS.filter(
      (item) => activeFilter === "all" || item.cat === activeFilter
    );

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

        <div className="faq-cats">
          {CATS.map(({ key, label }) => (
            <button
              key={key}
              className={`cat-btn${activeFilter === key ? " active" : ""}`}
              onClick={() => this.setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="faq-list">
          {visible.map((item, i) => {
            const isOpen = openIndices.has(i);
            return (
              <div
                key={item.num}
                className={`faq-item${isOpen ? " open" : ""}`}
              >
                <div className="faq-q" onClick={() => this.toggle(i)}>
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
          })}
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
}

export default FaqSection;