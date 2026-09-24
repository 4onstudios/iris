import { useEffect, useState } from "react";
import {
  BugIcon,
  Code2Icon,
  KeyRoundIcon,
  MessageSquareIcon,
  MonitorSmartphoneIcon,
  PaletteIcon,
  RouteIcon,
  ShieldCheckIcon,
  WorkflowIcon,
} from "../icons/FeatureIcons";

const THEME_SLIDES = [
  { image: "/images/d1.png", name: "Hopscotch" },
  { image: "/images/d2.png", name: "Pojoaque" },
  { image: "/images/d3.png", name: "Solarized Light" },
];

const FEATURES = [
  { icon: WorkflowIcon, title: "Agent workflows", desc: "Orchestrate multi-step coding tasks across your entire codebase with context-aware AI agents.", image: "/images/workflow.png" },
  { icon: ShieldCheckIcon, title: "Local-first privacy", desc: "Your code stays on your machine. Credentials under your policy, telemetry you control.", image: "/images/privacy.png" },
  { icon: KeyRoundIcon, title: "Bring your own keys", desc: "Connect your own provider keys and keep billing, access, and rotation in your control.", image: "/images/apikeys.png" },
  { icon: Code2Icon, title: "Open source core", desc: "Iris core code is open source so teams can inspect behavior and validate BYOK transparency.", image: "/images/opensource.png" },
  { icon: RouteIcon, title: "OpenRouter gateway", desc: "Use one OpenRouter key to access multiple providers through openrouter/<provider>/<model> routing.", image: "/images/models.png" },
  { icon: MessageSquareIcon, title: "AIRIS Chat", desc: "A deeply integrated chat panel that understands your codebase, imports, and runtime state.", image: "/images/chat.png" },
  { icon: BugIcon, title: "Intelligent debug", desc: "One-click debugging sessions that trace errors, suggest fixes, and apply them with your approval.", image: "/images/debug.png" },
  { icon: MonitorSmartphoneIcon, title: "Desktop + web", desc: "Run in browser or as a lightweight Tauri desktop app with local file system support.", image: "/images/deskweb.png" },
  { icon: PaletteIcon, title: "Beautiful theme change", desc: "Airis supports dynamic theme switching as one of its unique features.", image: "/images/d1.png" },
];

function ThemeCarousel() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setIndex((previous) => (previous + 1) % THEME_SLIDES.length);
    }, 1500);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="theme-carousel">
      <img
        key={index}
        src={THEME_SLIDES[index].image}
        alt={THEME_SLIDES[index].name}
        loading="lazy"
        className="theme-carousel-image"
      />
      <div className="theme-carousel-name">{THEME_SLIDES[index].name}</div>
      <div className="theme-carousel-dots">
        {THEME_SLIDES.map((_, slideIndex) => (
          <span
            key={slideIndex}
            className={`theme-dot${slideIndex === index ? " active" : ""}`}
            onClick={() => setIndex(slideIndex)}
          />
        ))}
      </div>
    </div>
  );
}

export default function FeaturesSection() {
  return (
    <section id="features" className="section reveal-on-scroll">
      <p className="section-label">Capabilities</p>
      <h2 className="section-title">Everything your team needs,<br />nothing you don't.</h2>
      <p className="section-sub">
        Built for real software delivery with model choice, codebase context, and approval-based execution.
      </p>
      <div className="features-grid">
        {FEATURES.map(({ icon: Icon, title, desc, image }) => (
          <div key={title} className="feat-card">
            <div className="feat-card-visual">
              {title === "Beautiful theme change" ? (
                <ThemeCarousel />
              ) : (
                <img src={image} alt={title} loading="lazy" />
              )}
            </div>
            <div className="feat-card-body">
              <div className="feat-icon">
                <Icon scale={20} strokeWidth={1.75} />
              </div>
              <div className="feat-title">{title}</div>
              <div className="feat-desc">{desc}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
