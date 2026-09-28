type PricingSectionProps = {
  onGetStarted: () => void;
  onSubscription: () => void;
};

const PLANS = [
  {
    name: "Free",
    description: "For solo developers exploring AIRIS.",
    price: "$0",
    highlight: "Base usage allowance included",
    features: ["50 AI completions/day", "50 chat messages/day", "Local-first mode"],
    buttonClassName: "ghost",
    buttonLabel: "Get started",
    action: "get-started",
  },
  {
    name: "Unlimited",
    description: "For developers who ship daily.",
    price: "$5",
    highlight: "Everything in Free, plus unlimited usage",
    features: ["Unlimited completions", "Unlimited chat", "BYOK support"],
    buttonClassName: "solid",
    buttonLabel: "Start free trial",
    badge: "Popular",
    action: "subscription",
  },
  {
    name: "Power",
    description: "For teams who need it all.",
    price: "$15",
    highlight: "Everything in Unlimited, plus team tools",
    features: ["Everything in Unlimited", "GitHub import", "On-site code execution"],
    buttonClassName: "ghost",
    buttonLabel: "Contact sales",
    badge: "Max Usage",
    action: "subscription",
  },
] as const;

export default function PricingSection({ onGetStarted, onSubscription }: PricingSectionProps) {
  return (
    <section id="pricing" className="pricing-section reveal-on-scroll">
      <p className="section-label centered">Pricing</p>
      <h2 className="section-title centered">Scale with confidence.</h2>
      <p className="section-sub centered">
        Start free. Move to higher tiers as your team grows. No vendor lock-in, ever.
      </p>
      <div className="plans">
        {PLANS.map((plan) => (
          <div key={plan.name} className={`plan${plan.name === "Unlimited" ? " featured" : ""}${plan.name === "Power" ? " max" : ""}`}>
            <div className="plan-top">
              <span className="plan-eyebrow">AIRIS</span>
              {"badge" in plan && <span className={`plan-badge${plan.name === "Power" ? " max-badge" : ""}`}>{plan.badge}</span>}
            </div>
            <div className="plan-name">{plan.name}</div>
            <div className="plan-desc">{plan.description}</div>
            <div className="plan-price">{plan.price}<span>/month</span></div>
            <div className="plan-highlight">{plan.highlight}</div>
            <div className="plan-divider" />
            {plan.features.map((feature) => (
              <div key={feature} className="plan-feature"><span className="check">✓</span>{feature}</div>
            ))}
            <button
              className={`plan-btn ${plan.buttonClassName}`}
              onClick={plan.action === "get-started" ? onGetStarted : onSubscription}
            >
              {plan.buttonLabel}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
