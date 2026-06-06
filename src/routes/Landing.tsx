import React, { Component } from "react";

import Button from "../components/Button";
import Header from "../containers/Header";
import PaymentPlan from "../containers/PaymentPlan";

import { withRouter } from "../library/utilities";
import Mixpanel from "../library/mixpanel";

import "../styles/Landing.css";
import FaqSection from "components/FaqSection";

type LandingAuthUser = {
  sub?: string;
  email?: string;
};

type LandingProps = {
  auth: {
    isAuthenticated: boolean;
    user: LandingAuthUser;
  };
  router: {
    // eslint-disable-next-line no-unused-vars
    navigate: (path: string) => void;
  };
};

class Landing extends Component<LandingProps> {
  constructor(props: LandingProps) {
    super(props);

    this.onGetStarted = this.onGetStarted.bind(this);
  }

  onGetStarted() {
    const { navigate } = this.props.router;
    navigate("/playground");
  }

  // componentDidMount() {
  //   const { user, isAuthenticated } = this.props.auth;

  //   if (isAuthenticated) {
  //     Mixpanel.identify(user.sub);
  //     Mixpanel.people.set({ email: user.email });
  //   }
  // }

  render() {
    const { navigate } = this.props.router;

    return (
      <>
        <div id="landing">
          <Header isTransparent />

          <div id="overTheFold">
            <div id="landingHeading">
              <span id="landingTitle">
                AI-native coding, <span>privacy first</span>
              </span>
              <p id="landingSubtitle">
                AIRIS is the intelligent secure editor built for professional
                teams: agent workflows, local-first controls, and enterprise
                trust in one workspace.
              </p>
            </div>
            <Button id="getStartedButton" isPrimary onClick={this.onGetStarted}>
              Get started
            </Button>
          </div>

          <div id="underTheFold">
            <div id="featuresSection">
              <div id="debugFeature">
                <img src="./images/debug_demo.jpg" alt="Debug workflow demo" />
                <div className="featureOverview">
                  <span>Ship faster with AI-native workflows</span>
                  <p>
                    Debug, refactor, and orchestrate coding tasks from one
                    interface designed to feel like premium developer tooling.
                  </p>
                </div>
              </div>
              <div id="chatbotFeature">
                <div className="featureOverview">
                  <span>Keep security and control by default</span>
                  <p>
                    Bring your own model keys, keep credentials under your
                    policy, and collaborate with AIRIS Chat without giving up
                    ownership of your environment.
                  </p>
                </div>
                <img src="./images/chatbot_demo.jpg" alt="Chatbot workflow demo" />
              </div>
            </div>

            {/* ── TRUST STRIP ─────────────────────────────────── */}
            <div id="trustStrip">
              <p className="trust-label">Trusted by engineering teams at</p>
              <div className="logo-strip">
                {["VERCEL", "STRIPE", "NOTION", "FIGMA", "LINEAR", "SUPABASE"].map(name => (
                  <span key={name} className="logo-item">{name}</span>
                ))}
              </div>
            </div>

            {/* ── FEATURES ────────────────────────────────────── */}
            <section id="features" className="section">
              <p className="section-label">Capabilities</p>
              <h2 className="section-title">Everything your team needs,<br />nothing you don't.</h2>
              <p className="section-sub">
                Built from the ground up for agentic development — not bolted on after the fact.
              </p>
              <div className="features-grid">
                {[
                  { icon: "✦", title: "Agent workflows", desc: "Orchestrate multi-step coding tasks across your entire codebase with context-aware AI agents." },
                  { icon: "⊕", title: "Local-first privacy", desc: "Your code stays on your machine. Credentials under your policy, telemetry you control." },
                  { icon: "◈", title: "Bring your own keys", desc: "Connect your own model API keys. Never share access tokens with a third-party proxy." },
                  { icon: "⌥", title: "AIRIS Chat", desc: "A deeply integrated chat panel that understands your codebase, imports, and runtime state." },
                  { icon: "⊘", title: "Intelligent debug", desc: "One-click debugging sessions that trace errors, suggest fixes, and apply them with your approval." },
                  { icon: "⊞", title: "GitHub integration", desc: "Import repos, review PRs, and manage branches — all from inside your AIRIS workspace." },
                ].map(({ icon, title, desc }) => (
                  <div key={title} className="feat-card">
                    <div className="feat-icon">{icon}</div>
                    <div className="feat-title">{title}</div>
                    <div className="feat-desc">{desc}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* ── HOW IT WORKS ────────────────────────────────── */}
            <section id="how-it-works" className="how-section">
              <p className="section-label">How it works</p>
              <h2 className="section-title">From prompt to pull request.</h2>
              <div className="steps">
                {[
                  { num: "01", label: "DESCRIBE", name: "State your intent", desc: "Type what you want to build or fix. AIRIS parses your intent and maps it to your codebase context.", active: true },
                  { num: "02", label: "PLAN", name: "Review the plan", desc: "AIRIS generates a task plan with discrete steps, dependencies, and acceptance criteria for you to approve.", active: true },
                  { num: "03", label: "SHIP", name: "Execute and review", desc: "Agents execute each step, propose diffs, run tests, and hand back control at every checkpoint.", active: false },
                ].map(({ num, label, name, desc, active }) => (
                  <div key={num} className="step">
                    <div className={`step-line${active ? " active" : ""}`} />
                    <div className="step-num">{num} — {label}</div>
                    <div className="step-name">{name}</div>
                    <div className="step-desc">{desc}</div>
                  </div>
                ))}
              </div>
            </section>


            <section id="pricingSection">
              <div id="subscriptionHeading">
                <p className="section-label centered">Pricing</p>
                <h2 className="section-title centered">Scale with confidence.</h2>
                <p className="section-sub centered">
                  Start with lightweight access and move to higher-capability
                  plans as your team adopts AIRIS across projects.
                </p>
              </div>

              <div id="pricingOptions">
                <PaymentPlan
                  key={0}
                  label="FREE"
                  price={0}
                  planKey="free_tier"
                  features={[
                    "50 code fixes/day",
                    "50 code scans/day",
                    "50 chatbot messages/day",
                  ]}
                  onClick={() => navigate("/playground")}
                />
                <PaymentPlan
                  isSelected
                  key={1}
                  label="UNLIMITED"
                  price={5}
                  planKey="unlimited"
                  features={[
                    "Unlimited code fixes",
                    "Unlimited code scans",
                    "Unlimited chatbot messages",
                  ]}
                  notActive
                  onClick={() => navigate("/subscription")}
                />
                <PaymentPlan
                  key={2}
                  label="POWER"
                  price={15}
                  planKey="power"
                  features={[
                    "Unlimited everything",
                    "Import from GitHub",
                    "Run your code on-site",
                  ]}
                  onClick={() => navigate("/subscription")}
                />
              </div>
            </section>

            <FaqSection />

            <section id="ctaSection">
              <h2>Ready to ship faster?</h2>
              <p>Join thousands of engineers building with AIRIS.</p>
              <div className="cta-actions">
                <Button
                  className={"btn-lg primary"}
                  isPrimary={true}
                  onClick={this.onGetStarted}
                >
                  Get started free
                </Button>
                <Button
                  className={"btn-lg secondary"}
                  isPrimary={false}
                >
                  Book a demo
                </Button>
              </div>
            </section>

            <footer id="airisFooter">
              <div className="footer-logo">AIRIS</div>
              <div className="footer-links">
                {[["Privacy", "/privacy"], ["Terms", "/terms"], ["Docs", "/docs"], ["Status", "/status"], ["GitHub", "https://github.com"]].map(([label, href]) => (
                  <a key={label} href={href}>{label}</a>
                ))}
              </div>
            </footer>
          </div>
        </div>
      </>
    );
  }
}

export default withRouter(Landing);
