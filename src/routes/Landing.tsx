import React, { Component } from "react";
import { withRouter } from "../library/utilities";
import "../styles/Landing.css";
import FaqSection from "../components/faq";
import { EditorPreview, Integrations, MetricsBar, SiteFooter, Testimonials } from "../components/Section";
import FeaturesSection from "../components/landing/FeaturesSection";
import PricingSection from "../components/landing/PricingSection";
import ShortcutsSection from "../components/landing/ShortcutsSection";
import { isTauri } from "../library/tauri";
import { AppleIcon, LinuxIcon, WindowsIcon } from "../components/icons/PlatfromIcons";
import { Sun, Moon, Auto } from "../components/icons";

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
        <FeaturesSection />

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

        <ShortcutsSection
          platform={shortcutPlatform}
          onPlatformChange={(platform) => this.setState({ shortcutPlatform: platform })}
        />

        <Integrations />

        <Testimonials />

        <PricingSection
          onGetStarted={this.onGetStarted}
          onSubscription={() => navigate("/subscription")}
        />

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
