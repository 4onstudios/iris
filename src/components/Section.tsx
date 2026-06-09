import React, { Component } from "react";
import "../../src/styles/Section.css";
import IRIS from "../../public/iris.png";

export class MetricsBar extends Component {
  render() {
    const metrics = [
      { num: "12k+", label: "Active developers\nin private beta", sub: "↑ 34% MOM" },
      { num: "4", label: "AI model providers\nsupported", sub: "OPENAI · ANTHROPIC · MISTRAL · OLLAMA" },
      { num: "<80ms", label: "Average completion\nlatency", sub: "P95 ACROSS ALL REGIONS" },
      { num: "100%", label: "Local-first\nby default", sub: "ZERO CODE EGRESS" },
    ];

    return (
      <section id="metricsSection">
        <div className="metrics-head">
          <div>
            <p className="section-label">By the numbers</p>
            <h2 className="section-title">Built for scale from day one.</h2>
          </div>
          <p className="section-sub" style={{ textAlign: "right", maxWidth: 320 }}>
            Numbers from our private beta — updated monthly as the platform grows.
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
        quote: "AIRIS is the first editor where the AI actually understands our codebase architecture — not just the file I have open. Switched our whole team in two days.",
        name: "Kofi Asante",
        role: "Staff Engineer · Paystack",
        initials: "KA",
        color: "accent",
        featured: true,
      },
      {
        quote: "The privacy model is what sold us. BYOK means our IP never touches a third-party proxy. For a fintech team, that's non-negotiable.",
        name: "Tanya Petrova",
        role: "CTO · Ledger Labs",
        initials: "TP",
        color: "green",
      },
      {
        quote: "I've tried Copilot, Cursor, Codeium. AIRIS is the only one that felt designed for how I actually work — context-first, not autocomplete-first.",
        name: "James Mwangi",
        role: "Solo founder · Buildspace alum",
        initials: "JM",
        color: "purple",
      },
    ];

    return (
      <section id="testimonialsSection">
        <p className="section-label">Testimonials</p>
        <h2 className="section-title">Engineers love it.</h2>
        <p className="section-sub">
          Don't take our word for it — here's what teams building with AIRIS say.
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
  icon: string;
  name: string;
  badge: string;
  featured?: boolean;
};

export class Integrations extends Component {
  render() {
    const items: Integration[] = [
      { icon: "🤖", name: "OpenAI", badge: "CONNECTED", featured: true },
      { icon: "⚡", name: "Anthropic", badge: "CONNECTED", featured: true },
      { icon: "🌊", name: "Mistral", badge: "BYOK" },
      { icon: "🦙", name: "Ollama", badge: "LOCAL" },
      { icon: "◈", name: "GitHub", badge: "POWER" },
      { icon: "☁", name: "Gemini", badge: "SOON" },
    ];

    const bullets = [
      "Connect your own model API keys",
      "Self-host with any OpenAI-compatible endpoint",
      "Sync repos from GitHub, GitLab, or Bitbucket",
    ];

    return (
      <section id="integrationsSection">
        <div className="int-layout">
          <div className="int-text">
            <p className="section-label">Integrations</p>
            <h2 className="section-title">Works with your entire stack.</h2>
            <p className="section-sub">
              AIRIS connects to the tools and models you already use. No migration. No lock-in.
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
                <div className={`int-icon bg-${featured ? "accent" : "default"}`}>{icon}</div>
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
              <button>Subscribe</button>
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
              Write, debug, and refactor with an AI that understands the full context of your
              codebase — not just the current file.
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
              src={IRIS}
              alt="AIRIS editor in action"
            />
          </div>
        </div>
      </section>
    );
  }
}