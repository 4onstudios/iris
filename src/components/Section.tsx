import React, { Component } from "react";
import "../../src/styles/Section.css";
import { AnthropicIcon, OllamaIcon, OpenRouterIcon, GitHubIcon, GoogleIcon, OpenAIIcon } from "../components/icons/ProviderIcon";

export class MetricsBar extends Component {
  render() {
    const metrics = [
      { num: "5+", label: "Model routes\nsupported", sub: "OPENAI · ANTHROPIC · GOOGLE · OLLAMA · OPENROUTER" },
      { num: "2", label: "Runtime modes", sub: "WEB + TAURI DESKTOP" },
      { num: "BYOK", label: "Enterprise key\nownership", sub: "YOUR KEYS, YOUR BILLING" },
      { num: "LIVE", label: "Runtime\ninsights", sub: "TOKENS · EVENTS · ACTIVITY" },
    ];

    return (
      <section id="metricsSection">
        <div className="metrics-head">
          <div>
            <p className="section-label">By the numbers</p>
            <h2 className="section-title">Built for control from day one.</h2>
          </div>
          <p className="section-sub" style={{ textAlign: "right", maxWidth: 320 }}>
            Product capabilities you can verify directly in workspace settings and runtime behavior.
          </p>
        </div>
        <div className="metrics-grid">
          {metrics.map(({ num, label, sub }) => (
            <div key={num} className="metric-card">
              <div className="metric-num">{num}</div>
              <div className="metric-label">{label}</div>
              <div className="metric-sub">{sub}</div>
            </div>
          ))}
        </div>
      </section>
    );
  }
}

type Testimonial = {
  quote: string;
  name: string;
  role: string;
  initials: string;
  color: "accent" | "green" | "purple";
  featured?: boolean;
};

export class Testimonials extends Component {
  render() {
    const items: Testimonial[] = [
      {
        quote: "Agent workflows plan and execute multi-step changes with approval checkpoints, so teams can move faster without losing control.",
        name: "Agentic Delivery",
        role: "Task plans, diffs, and review gates",
        initials: "AD",
        color: "accent",
        featured: true,
      },
      {
        quote: "BYOK and local-first execution keep provider access, billing, and credential lifecycle under your own enterprise policy.",
        name: "Security Posture",
        role: "BYOK, local runtime, policy alignment",
        initials: "SP",
        color: "green",
      },
      {
        quote: "OpenRouter adds a unified route for model selection while preserving direct provider options for teams that need flexibility.",
        name: "Model Flexibility",
        role: "OpenRouter + direct providers",
        initials: "MF",
        color: "purple",
      },
    ];

    return (
      <section id="testimonialsSection">
        <p className="section-label">Testimonials</p>
        <h2 className="section-title">Why teams choose AIRIS.</h2>
        <p className="section-sub">
          Core product advantages for secure and flexible AI development.
        </p>
        <div className="testi-grid">
          {items.map(({ quote, name, role, initials, color, featured }) => (
            <div key={name} className={`testi-card${featured ? " featured" : ""}`}>
              <div className="testi-stars">{"★★★★★"}</div>
              <p className="testi-quote">"{quote}"</p>
              <div className="testi-footer">
                <div className={`testi-avatar color-${color}`}>{initials}</div>
                <div>
                  <div className="testi-name">{name}</div>
                  <div className="testi-role">{role}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }
}

type Integration = {
  icon: React.FC<React.SVGProps<SVGSVGElement>>;
  name: string;
  badge: string;
  featured?: boolean;
};

export class Integrations extends Component {
  render() {
    const items: Integration[] = [
      { icon: OpenRouterIcon, name: "OpenRouter", badge: "UNIFIED", featured: true },
      { icon: OpenAIIcon, name: "OpenAI", badge: "CONNECTED", featured: true },
      { icon: AnthropicIcon, name: "Anthropic", badge: "CONNECTED" },
      { icon: GoogleIcon, name: "Google", badge: "CONNECTED" },
      { icon: OllamaIcon, name: "Ollama", badge: "LOCAL" },
      { icon: GitHubIcon, name: "GitHub", badge: "INTEGRATED" },
    ];

    const bullets = [
      "Use OPENROUTER_API_KEY for openrouter/<provider>/<model> routes",
      "Connect direct provider keys in Settings > API Keys",
      "Run local models with Ollama and keep code close to your environment",
    ];

    return (
      <section id="integrationsSection">
        <div className="int-layout">
          <div className="int-text">
            <p className="section-label">Integrations</p>
            <h2 className="section-title">Works with your entire stack.</h2>
            <p className="section-sub">
              AIRIS connects to the models and providers your team already uses. No forced migration, no lock-in.
            </p>
            <ul className="int-bullets">
              {bullets.map((b) => (
                <li key={b}><span className="int-bullet-dot" />{b}</li>
              ))}
            </ul>
          </div>
          <div className="int-grid">
            {items.map(({ icon, name, badge, featured }) => (
              <div key={name} className={`int-card${featured ? " featured" : ""}`}>
                <div className="int-icon-wrapper">
                  {icon({ width: 30, height: 30, color: "currentColor" })}
                </div>
                <div className="int-name">{name}</div>
                <span className={`int-badge${featured ? " active" : ""}`}>{badge}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }
}

export class SiteFooter extends Component {
  render() {
    const cols = [
      {
        title: "Product",
        links: [["Features", "#features"], ["Changelog", "/changelog"], ["Roadmap", "/roadmap"], ["Pricing", "#pricing"], ["Status", "/status"]],
      },
      {
        title: "Resources",
        links: [["Documentation", "/docs"], ["API reference", "/api"], ["GitHub", "https://github.com/iris"], ["Community", "/community"], ["Blog", "/blog"]],
      },
      {
        title: "Company",
        links: [["About", "/about"], ["Careers", "/careers"], ["Privacy policy", "/privacy"], ["Terms of service", "/terms"], ["Contact", "/contact"]],
      },
    ];

    return (
      <footer id="siteFooter">
        <div className="footer-inner">
          <div className="footer-brand-col">
            <div className="footer-logo">
              <span className="footer-logo-dot" />
              AIRIS
            </div>
            <p className="footer-tagline">
              The AI-native code editor built for professional teams. Local-first,
              privacy-forward, enterprise-ready.
            </p>
            <p className="footer-newsletter-label">STAY IN THE LOOP</p>
            <div className="footer-newsletter">
              <input type="email" placeholder="you@company.com" />
              <button className="btn-primary">Subscribe</button>
            </div>
          </div>

          {cols.map(({ title, links }) => (
            <div key={title} className="footer-col">
              <p className="footer-col-title">{title}</p>
              <ul className="footer-col-links">
                {links.map(([label, href]) => (
                  <li key={label}><a href={href}>{label}</a></li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="footer-bottom">
          <span className="footer-copy">© 2026 AIRIS Inc. All rights reserved.</span>
          <div className="footer-trust-badges">
            <span className="trust-badge">SOC 2</span>
            <span className="trust-badge">GDPR</span>
            <span className="trust-badge">LOCAL FIRST</span>
          </div>
        </div>
      </footer>
    );
  }
}

export class EditorPreview extends Component {
  render() {
    return (
      <section id="editorSection">
        <div className="editor-section-head">
          <div>
            <p className="section-label">Product</p>
            <h2 className="section-title">Your editor, supercharged.</h2>
            <p className="section-sub">
              Write, debug, and refactor with an AI that understands repository context, tracks
              token usage, and supports secure BYOK model access.
            </p>
          </div>
          <div className="editor-tags">
            <span className="editor-tag">✦ AI INLINE</span>
            <span className="editor-tag">⊕ LOCAL FIRST</span>
          </div>
        </div>

        <div className="editor-wrap">
          <div className="editor-topbar">
            <span className="ed-dot r" /><span className="ed-dot y" /><span className="ed-dot g" />
            <div className="ed-tabs">
              <span className="ed-tab active">AIRIS — workspace</span>
            </div>
          </div>
          <div className="editor-media">
            <img
              src="/iris.png"
              alt="AIRIS editor in action"
            />
          </div>
        </div>
      </section>
    );
  }
}