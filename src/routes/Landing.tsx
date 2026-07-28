import React, { Component } from "react";
import { withRouter } from "../library/utilities";
import "../styles/Landing.css";
import FaqSection from "../components/FaqSection";
import { EditorPreview, Integrations, MetricsBar, SiteFooter, Testimonials } from "../components/Section";
import { isTauri } from "../library/tauri";
import { AppleIcon, LinuxIcon, WindowsIcon } from "../components/icons/PlatfromIcons";
import { Sun, Moon, Auto } from "../components/icons";
import {
  WorkflowIcon,
  ShieldCheckIcon,
  KeyRoundIcon,
  Code2Icon,
  RouteIcon,
  MessageSquareIcon,
  BugIcon,
  MonitorSmartphoneIcon,
  PaletteIcon,
} from "../components/icons/FeatureIcons";


const APIKEYS = "/images/apikeys.png";
const CHAT_IMAGE = "/images/chat.png";
const MODELS = "/images/models.png";
const DESKWEB_IMAGE = "/images/deskweb.png";
const PRIVACY = "/images/privacy.png";
const DEBUG_IMAGE = "/images/debug.png";
const OPENSOURCE = "/images/opensource.png";
const WORKFLOWS = "/images/workflow.png";
const T1 = "/images/d1.png";
const T2 = "/images/d2.png";
const T3 = "/images/d3.png";

type ThemeSlide = { image: string; name: string };

const THEME_SLIDES: ThemeSlide[] = [
  { image: T1, name: "Hopscotch" },
  { image: T2, name: "Pojoaque" },
  { image: T3, name: "Solarized Light" },
];

function ThemeCarousel({ slides, interval = 1500 }: { slides: ThemeSlide[]; interval?: number }) {
  const [index, setIndex] = React.useState(0);

  React.useEffect(() => {
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % slides.length);
    }, interval);
    return () => clearInterval(timer);
  }, [slides.length, interval]);

  return (
    <div className="theme-carousel">
      <img
        key={index}
        src={slides[index].image}
        alt={slides[index].name}
        loading="lazy"
        className="theme-carousel-image"
      />
      <div className="theme-carousel-name">{slides[index].name}</div>
      <div className="theme-carousel-dots">
        {slides.map((_, i) => (
          <span
            key={i}
            className={`theme-dot${i === index ? " active" : ""}`}
            onClick={() => setIndex(i)}
          />
        ))}
      </div>
    </div>
  );
}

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

type PlatformId = "macos" | "windows" | "linux";

type LandingState = {
  preferredPlatform: PlatformId;
  downloadUrls: Record<PlatformId, string>;
  heroCommentIndex: number;
  theme: 'light' | 'dark';
  themeMode: 'light' | 'dark' | 'auto';
  shortcutPlatform: 'mac' | 'win';
};

const LATEST_RELEASE_URL = "https://github.com/osimuka/iris/releases/latest";
const GITHUB_RELEASES_API = "https://api.github.com/repos/osimuka/iris/releases/latest";

const PLATFORM_LABELS: Record<PlatformId, { icon: JSX.Element; ext: string }> = {
  macos: { icon: <AppleIcon width={28} height={28} color="#000" />, ext: ".dmg (Apple Silicon)" },
  windows: { icon: <WindowsIcon width={28} height={28} color="#000" />, ext: ".exe (64-bit)" },
  linux: { icon: <LinuxIcon width={28} height={28} color="#000" />, ext: ".AppImage" },
};


const HERO_COMMENTS = [
  "OpenRouter integrated: route across top models with one key",
  "BYOK at the core: bring your own provider keys",
  "Open source core: inspect behavior for full transparency",
  "Hugging Face support available alongside OpenAI, Anthropic, and Google",
];

type LandingShortcut = { mac: string; win: string; action: string };

const LANDING_SHORTCUT_GROUPS: Array<{ label: string; shortcuts: LandingShortcut[] }> = [
  {
    label: "Workspace",
    shortcuts: [
      { mac: "⌘ + B", win: "Ctrl + B", action: "Toggle sidebar" },
      { mac: "⌘ + J", win: "Ctrl + J", action: "Toggle AI assistant panel" },
      { mac: "⌘ + P", win: "Ctrl + P", action: "Quick open file" },
      { mac: "⌘ + `", win: "Ctrl + `", action: "Toggle terminal" },
    ],
  },
  {
    label: "Editor",
    shortcuts: [
      { mac: "⌘ + S", win: "Ctrl + S", action: "Save current file" },
      { mac: "⌘ + /", win: "Ctrl + /", action: "Toggle line comment" },
      { mac: "⌘ + ⇧ + F", win: "Ctrl + ⇧ + F", action: "Search across workspace" },
      { mac: "F12", win: "F12", action: "Go to definition" },
    ],
  },
  {
    label: "Review changes",
    shortcuts: [
      { mac: "⌘ + Enter", win: "Ctrl + Enter", action: "Accept all changes" },
      { mac: "⌘ + ⌫", win: "Ctrl + ⌫", action: "Undo all changes" },
      { mac: "]", win: "]", action: "Next hunk" },
      { mac: "[", win: "[", action: "Previous hunk" },
    ],
  },
];

function ShortcutKeys({ value }: { value: string }) {
  return (
    <span className="landing-shortcut-keys" aria-label={value}>
      {value.split("+").map((key, index) => (
        <React.Fragment key={`${key}-${index}`}>
          {index > 0 && <span className="landing-shortcut-plus">+</span>}
          <kbd>{key.trim()}</kbd>
        </React.Fragment>
      ))}
    </span>
  );
}

class Landing extends Component<LandingProps, LandingState> {
  private heroCommentTimer: ReturnType<typeof setInterval> | null = null;
  private revealObserver: IntersectionObserver | null = null;

  constructor(props: LandingProps) {
    super(props);
    const preferredPlatform = this.detectPreferredPlatform();
    const savedThemeMode = (localStorage.getItem('landing-theme-mode') || 'auto') as 'light' | 'dark' | 'auto';
    const defaultTheme = this.getDefaultTheme(savedThemeMode);

    this.state = {
      preferredPlatform,
      downloadUrls: {
        macos: LATEST_RELEASE_URL,
        windows: LATEST_RELEASE_URL,
        linux: LATEST_RELEASE_URL,
      },
      heroCommentIndex: 0,
      theme: defaultTheme,
      themeMode: savedThemeMode,
      shortcutPlatform: preferredPlatform === "macos" ? "mac" : "win",
    };

    this.onGetStarted = this.onGetStarted.bind(this);
    this.onNavGetStarted = this.onNavGetStarted.bind(this);
    this.onDownload = this.onDownload.bind(this);
    this.toggleTheme = this.toggleTheme.bind(this);
  }

  getDefaultTheme(mode: 'light' | 'dark' | 'auto'): 'light' | 'dark' {
    if (mode === 'light') return 'light';
    if (mode === 'dark') return 'dark';

    // Auto mode: determine based on time of day in user's timezone
    const now = new Date();
    const hours = now.getHours();
    // Light theme during day (6 AM - 6 PM), dark theme at night
    return hours >= 6 && hours < 18 ? 'light' : 'dark';
  }

  componentDidMount() {
    // In Tauri desktop mode, skip the marketing landing page and go straight
    // to the IDE.  This prevents the production build from showing the
    // download/landing page instead of the actual application.
    if (isTauri()) {
      this.props.router.navigate("/playground");
      return;
    }

    this.loadLatestDownloadUrls();

    const revealTargets = Array.from(document.querySelectorAll<HTMLElement>("#landing .reveal-on-scroll"));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduceMotion || !("IntersectionObserver" in window)) {
      revealTargets.forEach((target) => target.classList.add("is-revealed"));
    } else {
      this.revealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-revealed");
              this.revealObserver?.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12 },
      );
      revealTargets.forEach((target) => this.revealObserver?.observe(target));
    }

    this.heroCommentTimer = setInterval(() => {
      this.setState((prevState) => ({
        heroCommentIndex: (prevState.heroCommentIndex + 1) % HERO_COMMENTS.length,
      }));
    }, 3200);
  }

  componentWillUnmount() {
    if (this.heroCommentTimer) {
      clearInterval(this.heroCommentTimer);
      this.heroCommentTimer = null;
    }
    this.revealObserver?.disconnect();
    this.revealObserver = null;
  }

  detectPreferredPlatform(): PlatformId {
    const userAgentDataPlatform = (navigator as any)?.userAgentData?.platform;
    const platformSource = `${userAgentDataPlatform || ""} ${navigator.platform || ""} ${navigator.userAgent || ""}`.toLowerCase();

    if (platformSource.includes("mac") || platformSource.includes("darwin")) {
      return "macos";
    }

    if (platformSource.includes("win")) {
      return "windows";
    }

    return "linux";
  }

  pickAssetUrl(
    assets: Array<{ name?: string; browser_download_url?: string }> = [],
    priorityRegexes: RegExp[],
  ): string | null {
    for (const regex of priorityRegexes) {
      const asset = assets.find((candidate) => {
        const name = (candidate?.name || "").toLowerCase();
        return Boolean(candidate?.browser_download_url) && regex.test(name);
      });

      if (asset?.browser_download_url) {
        return asset.browser_download_url;
      }
    }

    return null;
  }

  async loadLatestDownloadUrls() {
    try {
      const response = await fetch(GITHUB_RELEASES_API, {
        headers: {
          Accept: "application/vnd.github+json",
        },
      });

      if (!response.ok) {
        return;
      }

      const release = await response.json();
      const assets = Array.isArray(release?.assets) ? release.assets : [];

      const macosUrl = this.pickAssetUrl(assets, [
        /\.dmg$/i,
        /\.pkg$/i,
        /mac|darwin|apple/i,
      ]);

      const windowsUrl = this.pickAssetUrl(assets, [
        /\.msi$/i,
        /\.exe$/i,
        /windows|win/i,
      ]);

      const linuxUrl = this.pickAssetUrl(assets, [
        /\.appimage$/i,
        /\.deb$/i,
        /\.rpm$/i,
        /linux/i,
      ]);

      this.setState({
        downloadUrls: {
          macos: macosUrl || LATEST_RELEASE_URL,
          windows: windowsUrl || LATEST_RELEASE_URL,
          linux: linuxUrl || LATEST_RELEASE_URL,
        },
      });
    } catch {
      // Keep fallback links to the latest release page when API lookup fails.
    }
  }

  onGetStarted() {
    this.props.router.navigate("/playground");
  }

  isDesktopDevice(): boolean {
    const userAgent = (navigator.userAgent || "").toLowerCase();
    const isMobileLikeDevice = /iphone|ipad|android|mobile|tablet|ipod/.test(userAgent);
    return !isMobileLikeDevice;
  }

  onNavGetStarted() {
    if (this.isDesktopDevice()) {
      this.onDownload();
      return;
    }

    this.onGetStarted();
  }

  getPreferredDownloadUrl(): string {
    const { preferredPlatform, downloadUrls } = this.state;
    return downloadUrls[preferredPlatform] || LATEST_RELEASE_URL;
  }

  onDownload(platform?: PlatformId) {
    const selectedPlatform = platform || this.state.preferredPlatform;
    const targetUrl = this.state.downloadUrls[selectedPlatform] || LATEST_RELEASE_URL;
    window.open(targetUrl, "_blank", "noopener,noreferrer");
  }

  toggleTheme() {
    const modes: ('light' | 'dark' | 'auto')[] = ['light', 'dark', 'auto'];
    const currentIndex = modes.indexOf(this.state.themeMode);
    const nextMode = modes[(currentIndex + 1) % modes.length];
    const nextTheme = this.getDefaultTheme(nextMode);

    this.setState({
      theme: nextTheme,
      themeMode: nextMode,
    });
    localStorage.setItem('landing-theme-mode', nextMode);
  }

  render() {
    const { navigate } = this.props.router;
    const { preferredPlatform, heroCommentIndex, themeMode, shortcutPlatform } = this.state;
    const { icon, ext } = PLATFORM_LABELS[preferredPlatform];

    const getThemeIcon = () => {
      switch (themeMode) {
        case 'light':
          return <Sun width={18} height={18} />;
        case 'dark':
          return <Moon width={18} height={18} />;
        case 'auto':
          return <Auto width={18} height={18} />;
      }
    };

    return (
      <div id="landing" data-theme={this.state.theme}>

        <nav id="airisNav">
          <div className="nav-logo">
            <span className="logo-dot" />
            AIRIS
          </div>
          <ul className="nav-links">
            <li><a href="#features">Features</a></li>
            <li><a href="#how-it-works">How it works</a></li>
            <li><a href="#shortcuts">Shortcuts</a></li>
            <li><a href="#pricing">Pricing</a></li>
            <li><a href="/docs">Docs</a></li>
          </ul>
          <div className="nav-ctas">
            <button className="btn-theme-toggle" onClick={this.toggleTheme} title={`Theme: ${themeMode}`}>
              {getThemeIcon()}
            </button>
            <button className="btn-ghost" onClick={() => navigate("/login")}>Sign in</button>
            <button className="btn-primary" onClick={this.onNavGetStarted}>Get started</button>
          </div>
        </nav>

        <section id="hero">
          <div className="hero-badge">
            <span className="badge-dot" />
            {HERO_COMMENTS[heroCommentIndex]}
          </div>

          <h1 id="heroTitle">
            AI-native coding workspace.<br />
            Built for <em style={{ fontStyle: "italic" }}>professional</em> teams.

            {/* AI-native coding, <br /><em>privacy first</em>. */}
          </h1>

          <p id="heroSubtitle">
            AIRIS combines agent workflows, local-first controls, and enterprise
            BYOK. Connect OpenAI, Anthropic, Google, Ollama, Hugging Face, or OpenRouter
            from one secure workspace. The core runtime is open source for
            full transparency.
          </p>

          <div className="hero-actions">
            <button className="btn-lg download-primary" onClick={() => this.onDownload()}>
              <span className="download-icon">{icon}</span>
              <span className="download-text">
                <span className="download-title">Download AIRIS</span>
                <span className="download-subtitle">Download {ext}</span>
              </span>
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
          <p className="trust-label">Built for secure AI engineering workflows</p>
          <div className="logo-strip">
            {["BYOK", "OPEN SOURCE CORE", "OPENROUTER", "OPENAI", "ANTHROPIC", "GOOGLE", "OLLAMA", "HUGGING FACE"].map(name => (
              <span key={name} className="logo-item">{name}</span>
            ))}
          </div>
        </div>
        <MetricsBar />
        <section id="features" className="section reveal-on-scroll">
          <p className="section-label">Capabilities</p>
          <h2 className="section-title">Everything your team needs,<br />nothing you don't.</h2>
          <p className="section-sub">
            Built for real software delivery with model choice, codebase context, and approval-based execution.
          </p>
          <div className="features-grid">
            {[
              { icon: WorkflowIcon, title: "Agent workflows", desc: "Orchestrate multi-step coding tasks across your entire codebase with context-aware AI agents.", image: WORKFLOWS },
              { icon: ShieldCheckIcon, title: "Local-first privacy", desc: "Your code stays on your machine. Credentials under your policy, telemetry you control.", image: PRIVACY },
              { icon: KeyRoundIcon, title: "Bring your own keys", desc: "Connect your own provider keys and keep billing, access, and rotation in your control.", image: APIKEYS },
              { icon: Code2Icon, title: "Open source core", desc: "Iris core code is open source so teams can inspect behavior and validate BYOK transparency.", image: OPENSOURCE },
              { icon: RouteIcon, title: "OpenRouter gateway", desc: "Use one OpenRouter key to access multiple providers through openrouter/<provider>/<model> routing.", image: MODELS },
              { icon: MessageSquareIcon, title: "AIRIS Chat", desc: "A deeply integrated chat panel that understands your codebase, imports, and runtime state.", image: CHAT_IMAGE },
              { icon: BugIcon, title: "Intelligent debug", desc: "One-click debugging sessions that trace errors, suggest fixes, and apply them with your approval.", image: DEBUG_IMAGE },
              { icon: MonitorSmartphoneIcon, title: "Desktop + web", desc: "Run in browser or as a lightweight Tauri desktop app with local file system support.", image: DESKWEB_IMAGE },
              { icon: PaletteIcon, title: "Beautiful theme change", desc: "Airis supports dynamic theme switching as one of its unique features.", image: T1 },
            ].map(({ icon: Icon, title, desc, image }) => (
              <div key={title} className="feat-card">
                <div className="feat-card-visual">
                  {title === "Beautiful theme change" ? (
                    <ThemeCarousel slides={THEME_SLIDES} interval={1500} />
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

        <EditorPreview />

        <section id="how-it-works" className="how-section reveal-on-scroll">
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

        <section id="shortcuts" className="shortcuts-section reveal-on-scroll" aria-labelledby="shortcuts-title">
          <div className="shortcuts-heading">
            <div>
              <p className="section-label shortcuts-label">AIRIS Shortcuts</p>
              <h2 id="shortcuts-title" className="shortcuts-title">Stay in the flow.</h2>
              <p className="shortcuts-subtitle">Everyday AIRIS actions are ready at your fingertips, so your hands can stay on the keyboard.</p>
            </div>
            <div className="shortcuts-platform-toggle" role="group" aria-label="Shortcut platform">
              <button
                className={shortcutPlatform === "mac" ? "active" : ""}
                onClick={() => this.setState({ shortcutPlatform: "mac" })}
                aria-pressed={shortcutPlatform === "mac"}
              >macOS</button>
              <button
                className={shortcutPlatform === "win" ? "active" : ""}
                onClick={() => this.setState({ shortcutPlatform: "win" })}
                aria-pressed={shortcutPlatform === "win"}
              >Windows / Linux</button>
            </div>
          </div>
          <div className="shortcuts-grid">
            {LANDING_SHORTCUT_GROUPS.map((group) => (
              <div className="landing-shortcut-group" key={group.label}>
                <h3>{group.label}</h3>
                <div className="landing-shortcut-list">
                  {group.shortcuts.map((shortcut) => (
                    <div className="landing-shortcut-row" key={shortcut.action}>
                      <span>{shortcut.action}</span>
                      <ShortcutKeys value={shortcut[shortcutPlatform]} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <a className="shortcuts-reference-link" href="/docs/keyboard-shortcuts">View the complete shortcut reference <span aria-hidden="true">→</span></a>
        </section>

        <Integrations />

        <Testimonials />

        <section id="pricing" className="pricing-section reveal-on-scroll">
          <p className="section-label centered">Pricing</p>
          <h2 className="section-title centered">Scale with confidence.</h2>
          <p className="section-sub centered">
            Start free. Move to higher tiers as your team grows. No vendor lock-in, ever.
          </p>
          <div className="plans">
            <div className="plan">
              <div className="plan-top">
                <span className="plan-eyebrow">AIRIS</span>
              </div>
              <div className="plan-name">Free</div>
              <div className="plan-desc">For solo developers exploring AIRIS.</div>
              <div className="plan-price">$0<span>/month</span></div>
              <div className="plan-highlight">Base usage allowance included</div>
              <div className="plan-divider" />
              {["50 AI completions/day", "50 chat messages/day", "Local-first mode"].map(f => (
                <div key={f} className="plan-feature"><span className="check">✓</span>{f}</div>
              ))}
              <button className="plan-btn ghost" onClick={this.onGetStarted}>Get started</button>
            </div>

            <div className="plan featured">
              <div className="plan-top">
                <span className="plan-eyebrow">AIRIS</span>
                <span className="plan-badge">Popular</span>
              </div>
              <div className="plan-name">Unlimited</div>
              <div className="plan-desc">For developers who ship daily.</div>
              <div className="plan-price">$5<span>/month</span></div>
              <div className="plan-highlight">Everything in Free, plus unlimited usage</div>
              <div className="plan-divider" />
              {["Unlimited completions", "Unlimited chat", "BYOK support"].map(f => (
                <div key={f} className="plan-feature"><span className="check">✓</span>{f}</div>
              ))}
              <button className="plan-btn solid" onClick={() => navigate("/subscription")}>Start free trial</button>
            </div>

            <div className="plan max">
              <div className="plan-top">
                <span className="plan-eyebrow">AIRIS</span>
                <span className="plan-badge max-badge">Max Usage</span>
              </div>
              <div className="plan-name">Power</div>
              <div className="plan-desc">For teams who need it all.</div>
              <div className="plan-price">$15<span>/month</span></div>
              <div className="plan-highlight">Everything in Unlimited, plus team tools</div>
              <div className="plan-divider" />
              {["Everything in Unlimited", "GitHub import", "On-site code execution"].map(f => (
                <div key={f} className="plan-feature"><span className="check">✓</span>{f}</div>
              ))}
              <button className="plan-btn ghost" onClick={() => navigate("/subscription")}>Contact sales</button>
            </div>
          </div>
        </section>

        <FaqSection />

        <div id="ctaSection" className="reveal-on-scroll">
          <h2>Ready to ship faster?</h2>
          <p>Build with a privacy-first workspace and your own model stack.</p>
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
