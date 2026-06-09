
//     return (
//       <>
//         <div id="landing">
//           <Header isTransparent />

//           <div id="overTheFold">
//             <div id="landingHeading">
//               <span id="landingTitle">
//                 AI-native coding, <span>privacy first</span>
//               </span>
//               <p id="landingSubtitle">
//                 AIRIS is the intelligent secure editor built for professional
//                 teams: agent workflows, local-first controls, and enterprise
//                 trust in one workspace.
//               </p>
//             </div>
//             <Button id="getStartedButton" isPrimary onClick={this.onGetStarted}>
//               Get started
//             </Button>
//           </div>

//           <div id="underTheFold">
//             <div id="featuresSection">
//               <div id="debugFeature">
//                 <img src="./images/debug_demo.jpg" alt="Debug workflow demo" />
//                 <div className="featureOverview">
//                   <span>Ship faster with AI-native workflows</span>
//                   <p>
//                     Debug, refactor, and orchestrate coding tasks from one
//                     interface designed to feel like premium developer tooling.
//                   </p>
//                 </div>
//               </div>
//               <div id="chatbotFeature">
//                 <div className="featureOverview">
//                   <span>Keep security and control by default</span>
//                   <p>
//                     Bring your own model keys, keep credentials under your
//                     policy, and collaborate with AIRIS Chat without giving up
//                     ownership of your environment.
//                   </p>
//                 </div>
//                 <img src="./images/chatbot_demo.jpg" alt="Chatbot workflow demo" />
//               </div>
//             </div>

//             {/* ── TRUST STRIP ─────────────────────────────────── */}
//             <div id="trustStrip">
//               <p className="trust-label">Trusted by engineering teams at</p>
//               <div className="logo-strip">
//                 {["VERCEL", "STRIPE", "NOTION", "FIGMA", "LINEAR", "SUPABASE"].map(name => (
//                   <span key={name} className="logo-item">{name}</span>
//                 ))}
//               </div>
//             </div>

//             {/* ── FEATURES ────────────────────────────────────── */}
//             <section id="features" className="section">
//               <p className="section-label">Capabilities</p>
//               <h2 className="section-title">Everything your team needs,<br />nothing you don't.</h2>
//               <p className="section-sub">
//                 Built from the ground up for agentic development — not bolted on after the fact.
//               </p>
//               <div className="features-grid">
//                 {[
//                   { icon: "✦", title: "Agent workflows", desc: "Orchestrate multi-step coding tasks across your entire codebase with context-aware AI agents." },
//                   { icon: "⊕", title: "Local-first privacy", desc: "Your code stays on your machine. Credentials under your policy, telemetry you control." },
//                   { icon: "◈", title: "Bring your own keys", desc: "Connect your own model API keys. Never share access tokens with a third-party proxy." },
//                   { icon: "⌥", title: "AIRIS Chat", desc: "A deeply integrated chat panel that understands your codebase, imports, and runtime state." },
//                   { icon: "⊘", title: "Intelligent debug", desc: "One-click debugging sessions that trace errors, suggest fixes, and apply them with your approval." },
//                   { icon: "⊞", title: "GitHub integration", desc: "Import repos, review PRs, and manage branches — all from inside your AIRIS workspace." },
//                 ].map(({ icon, title, desc }) => (
//                   <div key={title} className="feat-card">
//                     <div className="feat-icon">{icon}</div>
//                     <div className="feat-title">{title}</div>
//                     <div className="feat-desc">{desc}</div>
//                   </div>
//                 ))}
//               </div>
//             </section>

//             {/* ── HOW IT WORKS ────────────────────────────────── */}
//             <section id="how-it-works" className="how-section">
//               <p className="section-label">How it works</p>
//               <h2 className="section-title">From prompt to pull request.</h2>
//               <div className="steps">
//                 {[
//                   { num: "01", label: "DESCRIBE", name: "State your intent", desc: "Type what you want to build or fix. AIRIS parses your intent and maps it to your codebase context.", active: true },
//                   { num: "02", label: "PLAN", name: "Review the plan", desc: "AIRIS generates a task plan with discrete steps, dependencies, and acceptance criteria for you to approve.", active: true },
//                   { num: "03", label: "SHIP", name: "Execute and review", desc: "Agents execute each step, propose diffs, run tests, and hand back control at every checkpoint.", active: false },
//                 ].map(({ num, label, name, desc, active }) => (
//                   <div key={num} className="step">
//                     <div className={`step-line${active ? " active" : ""}`} />
//                     <div className="step-num">{num} — {label}</div>
//                     <div className="step-name">{name}</div>
//                     <div className="step-desc">{desc}</div>
//                   </div>
//                 ))}
//               </div>
//             </section>



import React, { Component } from "react";
import { withRouter } from "../library/utilities";
import "../styles/Landing.css";
import FaqSection from "../components/FaqSection";
import { EditorPreview, Integrations, MetricsBar, SiteFooter, Testimonials } from "../components/Section";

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
    navigate: (path: string) => void;
  };
};

class Landing extends Component<LandingProps> {
  constructor(props: LandingProps) {
    super(props);
    this.onGetStarted = this.onGetStarted.bind(this);
  }

  onGetStarted() {
    this.props.router.navigate("/playground");
  }

  render() {
    const { navigate } = this.props.router;

    return (
      <div id="landing">

        <nav id="airisNav">
          <div className="nav-logo">
            <span className="logo-dot" />
            AIRIS
          </div>
          <ul className="nav-links">
            <li><a href="#features">Features</a></li>
            <li><a href="#how-it-works">How it works</a></li>
            <li><a href="#pricing">Pricing</a></li>
            <li><a href="/docs">Docs</a></li>
          </ul>
          <div className="nav-ctas">
            <button className="btn-ghost" onClick={() => navigate("/login")}>Sign in</button>
            <button className="btn-primary" onClick={this.onGetStarted}>Get started</button>
          </div>
        </nav>

        <section id="hero">
          <div className="hero-badge">
            <span className="badge-dot" />
            Now in private beta — request access
          </div>

          <h1 id="heroTitle">
            Intelligent editor.<br />
            Built for <em>serious</em> teams.

            {/* AI-native coding, <br /><em>privacy first</em>. */}
          </h1>

          <p id="heroSubtitle">
            AIRIS is the intelligent secure editor built for professional
            teams: agent workflows, local-first controls, and enterprise
            trust in one workspace.
          </p>

          <div className="hero-actions">
            <button className="btn-lg primary" onClick={this.onGetStarted}>
              Get started free
            </button>
            <button className="btn-lg secondary">
              ▶ Watch demo
            </button>
          </div>

          <div className="hero-terminal">
            <div className="terminal-bar">
              <span className="t-dot r" /><span className="t-dot y" /><span className="t-dot g" />
              <span className="terminal-title">airis — workspace</span>
            </div>
            <div className="terminal-video">
              <video
                autoPlay
                muted
                loop
                playsInline
              >
                <source src="/iris.mp4" type="video/mp4" />
              </video>
            </div>
          </div>
        </section>

        <div id="trustStrip">
          <p className="trust-label">Trusted by engineering teams at</p>
          <div className="logo-strip">
            {["VERCEL", "STRIPE", "NOTION", "FIGMA", "LINEAR", "SUPABASE"].map(name => (
              <span key={name} className="logo-item">{name}</span>
            ))}
          </div>
        </div>
        <MetricsBar />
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

        <EditorPreview />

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

        <Integrations />

        <Testimonials />

        <section id="pricing" className="pricing-section">
          <p className="section-label centered">Pricing</p>
          <h2 className="section-title centered">Scale with confidence.</h2>
          <p className="section-sub centered">
            Start free. Move to higher tiers as your team grows. No vendor lock-in, ever.
          </p>
          <div className="plans">
            <div className="plan">
              <div className="plan-name">Free</div>
              <div className="plan-price">$0<span>/mo</span></div>
              <div className="plan-desc">For solo developers exploring AIRIS.</div>
              <div className="plan-divider" />
              {["50 AI completions/day", "50 chat messages/day", "Local-first mode"].map(f => (
                <div key={f} className="plan-feature">✓ {f}</div>
              ))}
              <button className="plan-btn ghost" onClick={this.onGetStarted}>Get started</button>
            </div>

            <div className="plan featured">
              <div className="plan-badge">MOST POPULAR</div>
              <div className="plan-name">Unlimited</div>
              <div className="plan-price">$5<span>/mo</span></div>
              <div className="plan-desc">For developers who ship daily.</div>
              <div className="plan-divider" />
              {["Unlimited completions", "Unlimited chat", "BYOK support"].map(f => (
                <div key={f} className="plan-feature">✓ {f}</div>
              ))}
              <button className="plan-btn solid" onClick={() => navigate("/subscription")}>Start free trial</button>
            </div>

            <div className="plan">
              <div className="plan-name">Power</div>
              <div className="plan-price">$15<span>/mo</span></div>
              <div className="plan-desc">For teams who need it all.</div>
              <div className="plan-divider" />
              {["Everything in Unlimited", "GitHub import", "On-site code execution"].map(f => (
                <div key={f} className="plan-feature">✓ {f}</div>
              ))}
              <button className="plan-btn ghost" onClick={() => navigate("/subscription")}>Contact sales</button>
            </div>
          </div>
        </section>


        <FaqSection />

        <div id="ctaSection">
          <h2>Ready to ship faster?</h2>
          <p>Join thousands of engineers building with AIRIS.</p>
          <div className="cta-actions">
            <button className="btn-lg primary" onClick={this.onGetStarted}>Get started free</button>
          </div>
        </div>

        <SiteFooter />

      </div>
    );
  }
}

export default withRouter(Landing);
