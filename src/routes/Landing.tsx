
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
import { isTauri } from "../library/tauri";
import { AppleIcon, LinuxIcon, WindowsIcon } from "../components/icons/PlatfromIcons";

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

  constructor(props: LandingProps) {
    super(props);
    const preferredPlatform = this.detectPreferredPlatform();

    this.state = {
      preferredPlatform,
      downloadUrls: {
        macos: LATEST_RELEASE_URL,
        windows: LATEST_RELEASE_URL,
        linux: LATEST_RELEASE_URL,
      },
      heroCommentIndex: 0,
    };

    this.onGetStarted = this.onGetStarted.bind(this);
    this.onNavGetStarted = this.onNavGetStarted.bind(this);
    this.onDownload = this.onDownload.bind(this);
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

  render() {
    const { navigate } = this.props.router;
    const { preferredPlatform, heroCommentIndex } = this.state;
    const { icon, ext } = PLATFORM_LABELS[preferredPlatform];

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
            Built for <em>professional</em> teams.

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
        <section id="features" className="section">
          <p className="section-label">Capabilities</p>
          <h2 className="section-title">Everything your team needs,<br />nothing you don't.</h2>
          <p className="section-sub">
            Built for real software delivery with model choice, codebase context, and approval-based execution.
          </p>
          <div className="features-grid">
            {[
              { icon: "✦", title: "Agent workflows", desc: "Orchestrate multi-step coding tasks across your entire codebase with context-aware AI agents." },
              { icon: "⊕", title: "Local-first privacy", desc: "Your code stays on your machine. Credentials under your policy, telemetry you control." },
              { icon: "◈", title: "Bring your own keys", desc: "Connect your own provider keys and keep billing, access, and rotation in your control." },
              { icon: "⌘", title: "Open source core", desc: "Iris core code is open source so teams can inspect behavior and validate BYOK transparency." },
              { icon: "◎", title: "OpenRouter gateway", desc: "Use one OpenRouter key to access multiple providers through openrouter/<provider>/<model> routing." },
              { icon: "⌥", title: "AIRIS Chat", desc: "A deeply integrated chat panel that understands your codebase, imports, and runtime state." },
              { icon: "⊘", title: "Intelligent debug", desc: "One-click debugging sessions that trace errors, suggest fixes, and apply them with your approval." },
              { icon: "⊞", title: "Desktop + web", desc: "Run in browser or as a lightweight Tauri desktop app with local file system support." },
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

        <div id="ctaSection">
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
