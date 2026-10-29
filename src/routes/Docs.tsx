import React, { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { MDXProvider } from "@mdx-js/react";
import { Sun, Moon, Auto } from "../components/icons";
import {
  DocVideo,
  DocKeyTable,
  FeatureGrid,
  StepList,
  DashboardTabs,
  PlatformCompare,
  ShortcutPage,
  PromptExample,
  CalloutBox,
  SlashCommandTable,
  IssueAccordion,
  TutorialStep,
  PlatformTabs
} from "../components/DocsComponents";

export {
  DocVideo,
  DocKeyTable,
  FeatureGrid,
  StepList,
  DashboardTabs,
  PlatformCompare,
  ShortcutPage,
  PromptExample,
  CalloutBox,
  SlashCommandTable,
  IssueAccordion,
  TutorialStep,
  PlatformTabs
};

import OverViewDoc from "../docs/0.overview.mdx";
import GettingStartedDoc from "../docs/1.getting-started.mdx";
import FeaturesDoc from "../docs/2.features.mdx";
import TroubleshootingDoc from "../docs/3.troubleshooting.mdx";
import TutorialDoc from "../docs/4.tutorial.mdx";
import IntroVideosDoc from "../docs/5.intro-videos.mdx";
import HowToUseAgentsDoc from "../docs/6.how-to-use-agents.mdx";
import KeyboardShortcutsDoc from "../docs/7.keyboard-shortcuts.mdx";
import PrivacySecurityDoc from "../docs/8.privacy-security.mdx";
import AboutAirisDoc from "../docs/9.about-airis.mdx";
import InstallationDoc from "../docs/10.installation.mdx";
import ProvidersModelsDoc from "../docs/11.providers-and-models.mdx";
import WorkspacesFilesDoc from "../docs/12.workspaces-and-files.mdx";
import PlansReviewDoc from "../docs/13.plans-and-review.mdx";
import TerminalCommandsDoc from "../docs/14.terminal-and-commands.mdx";
import SettingsReferenceDoc from "../docs/15.settings-reference.mdx";
import ExtensionsDoc from "../docs/16.extensions.mdx";
import FaqDoc from "../docs/17.faq.mdx";
import ReleaseNotesDoc from "../docs/18.release-notes.mdx";
import { searchDocs, type SearchDocument } from "../docs/searchIndex";

import "../styles/Docs.css";

const GET_STARTED_IMG = "/images/theModel.png";
const DOCS_VERSION = "0.36.8";
const DOC_SOURCE_FILES: Record<string, string> = {
  overview: "0.overview.mdx", "getting-started": "1.getting-started.mdx", features: "2.features.mdx",
  troubleshooting: "3.troubleshooting.mdx", tutorial: "4.tutorial.mdx", "intro-videos": "5.intro-videos.mdx",
  "how-to-use-agents": "6.how-to-use-agents.mdx", "keyboard-shortcuts": "7.keyboard-shortcuts.mdx",
  "privacy-security": "8.privacy-security.mdx", "about-airis": "9.about-airis.mdx", installation: "10.installation.mdx",
  "providers-and-models": "11.providers-and-models.mdx", "workspaces-and-files": "12.workspaces-and-files.mdx",
  "plans-and-review": "13.plans-and-review.mdx", "terminal-and-commands": "14.terminal-and-commands.mdx",
  "settings-reference": "15.settings-reference.mdx", extensions: "16.extensions.mdx", faq: "17.faq.mdx",
  "release-notes": "18.release-notes.mdx",
};

type DocMeta = { title: string; description: string };

type DocsCard = {
  icon: "compass" | "plug" | "sparkles";
  title: string;
  description: string;
  targetSection: string;
};

type DocsSection = {
  id: string;
  label: string;
  component: ComponentType;
  meta: DocMeta;
};

type DocsNavItem = { id: string; label: string };
type DocsNavGroup = { label: string; items: DocsNavItem[] };

const docsCards: DocsCard[] = [
  {
    icon: "compass",
    title: "Get started fast",
    description: "Open a workspace, connect a provider, and run your first agent task.",
    targetSection: "getting-started",
  },
  {
    icon: "plug",
    title: "Connect your provider",
    description: "Bring your own keys for OpenAI, Anthropic, Google, OpenRouter, Ollama, or Hugging Face.",
    targetSection: "getting-started",
  },
  {
    icon: "sparkles",
    title: "Explore agent workflows",
    description: "See how AIRIS plans, edits, and verifies changes across your project.",
    targetSection: "features",
  },
];

const docsGroups: DocsNavGroup[] = [
  {
    label: "OVERVIEW",
    items: [
      { id: "overview", label: "Overview" },
      { id: "release-notes", label: "Release notes" },
    ],
  },
  {
    label: "GET STARTED",
    items: [
      { id: "about-airis", label: "About Airis" },
      { id: "installation", label: "Install AIRIS" },
      { id: "getting-started", label: "Getting started" },
      { id: "tutorial", label: "Tutorial" },
      { id: "intro-videos", label: "Intro videos" },
    ],
  },
  {
    label: "AGENTS",
    items: [
      { id: "how-to-use-agents", label: "How to use agents" },
      { id: "plans-and-review", label: "Plans and review" },
      { id: "workspaces-and-files", label: "Workspaces and files" },
      { id: "terminal-and-commands", label: "Terminal and commands" },
      { id: "troubleshooting", label: "Troubleshooting" },
    ],
  },
  {
    label: "REFERENCE",
    items: [
      { id: "features", label: "Features" },
      { id: "providers-and-models", label: "Providers and models" },
      { id: "settings-reference", label: "Settings reference" },
      { id: "extensions", label: "Extensions and integrations" },
      { id: "keyboard-shortcuts", label: "Keyboard shortcuts" },
      { id: "privacy-security", label: "Privacy and security" },
      { id: "faq", label: "FAQ" },
    ],
  },
];

// flat ordered list for prev/next
const NAV_ORDER = docsGroups.flatMap((g) => g.items.map((i) => i.id));

type TocEntry = { id: string; text: string; level: 2 | 3 };

function toId(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function h2(text: string): TocEntry { return { id: toId(text), text, level: 2 }; }
function h3(text: string): TocEntry { return { id: toId(text), text, level: 3 }; }

const PAGE_HEADINGS: Record<string, TocEntry[]> = {
  "release-notes": [
    h2("AIRIS 0.36.8"),
    h3("More reliable merge-conflict controls"),
    h2("AIRIS 0.22.0"),
    h3("Workspace switching on macOS"),
    h3("Clearer agent progress"),
    h3("Better composer and context handling"),
    h3("More accurate source-control counts"),
    h3("Flexible workspace layouts"),
    h2("Upgrade guidance"),
  ],
  "about-airis": [
    h2("What AIRIS is for"),
    h2("How the workflow works"),
    h2("Platform options"),
    h2("Supported providers"),
    h2("Token optimization"),
    h2("Next steps"),
  ],
  "getting-started": [
    h2("Choose your setup"),
    h2("Connect a provider"),
    h2("Open a workspace"),
    h2("Run your first task"),
    h2("Tips for getting the most out of AIRIS"),
    h2("Next steps"),
  ],
  "installation": [
    h2("Choose a platform"),
    h2("Install the desktop app"),
    h2("Browser requirements"),
    h2("Update AIRIS"),
  ],
  "providers-and-models": [
    h2("Add and test a provider"),
    h2("OpenRouter and Hugging Face model names"),
    h2("Local runtimes"),
    h2("Cost and rate limits"),
  ],
  "workspaces-and-files": [
    h2("Open a workspace"),
    h2("Workspace boundaries"),
    h2("Large projects"),
    h2("Re-indexing and external changes"),
    h2("Recent workspaces on macOS"),
  ],
  "plans-and-review": [
    h2("The review loop"),
    h2("Writing better plans"),
    h2("Reviewing a diff"),
    h2("When the plan is wrong"),
  ],
  "terminal-and-commands": [
    h2("Open the terminal"),
    h2("Command approvals"),
    h2("Terminal troubleshooting"),
  ],
  "settings-reference": [
    h2("IDE Config"),
    h2("AI Agent"),
    h2("Skills"),
    h2("API Keys (desktop only)"),
    h2("MCP Servers (desktop only)"),
    h2("AHP Connections"),
    h3("Connect from Settings (desktop only)"),
    h3("Connect from the Terminal"),
    h3("Security and Current Limits"),
  ],
  "extensions": [
    h2("Extensions panel"),
    h2("Bundled modules"),
    h2("External extensions"),
    h2("Filter tokens"),
    h2("Accounts"),
  ],
  "faq": [
    h2("Does AIRIS upload my whole codebase?"),
    h2("Where are my API keys stored?"),
    h2("Can I use a local model?"),
    h2("Why does AIRIS need folder permission?"),
    h2("Does AIRIS work offline?"),
    h2("Which model should I choose?"),
  ],
  "tutorial": [
    h2("What you will build"),
    h2("The steps"),
    h2("What just happened"),
    h2("Try something harder"),
  ],
  "intro-videos": [
    h2("Getting started in 3 minutes"),
    h2("The plan → review → approve loop"),
    h2("Token optimization and the observability dashboard"),
    h2("BYOK setup for teams"),
  ],
  "how-to-use-agents": [
    h2("How the agent reads your code"),
    h2("Writing effective prompts"),
    h3("Be specific about the outcome"),
    h3("Name the files and functions you care about"),
    h3("Ask for a plan before executing on large tasks"),
    h2("Multi-step tasks"),
    h2("Slash commands"),
    h2("Approval modes"),
    h2("Using context files"),
    h2("When the agent gets it wrong"),
  ],
  "troubleshooting": [
    h2("Getting more help"),
  ],
  "features": [
    h2("Agent workflow"),
    h3("Multi-step tasks"),
    h3("LSP integration"),
    h3("Approval checkpoints"),
    h2("Knowledge graph and token optimization"),
    h2("Observability dashboard"),
    h2("Privacy and local-first design"),
    h2("Dual platform"),
  ],
  "keyboard-shortcuts": [],
  "privacy-security": [
    h2("What stays on your machine"),
    h2("What does leave your machine"),
    h2("API key storage"),
    h2("Analytics"),
    h2("BYOK security model"),
    h2("Content Security Policy"),
    h2("Open source"),
  ],
};

function DocsSearch({
  open,
  onClose,
  documents,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  documents: SearchDocument[];
  onNavigate: (id: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const results = useMemo(() => searchDocs(query, documents).slice(0, 8), [query, documents]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(results.length - 1, 0)));
  }, [results.length]);

  if (!open) return null;

  function choose(id: string) {
    onNavigate(id);
    onClose();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      onClose();
    } else if (event.key === "ArrowDown" && results.length) {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % results.length);
    } else if (event.key === "ArrowUp" && results.length) {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + results.length) % results.length);
    } else if (event.key === "Enter" && results[activeIndex]) {
      event.preventDefault();
      choose(results[activeIndex].id);
    }
  }

  return (
    <div className="docs-search-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="docs-search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Search AIRIS documentation"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="docs-search-input-wrap">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search documentation…"
            aria-label="Search documentation"
          />
          <kbd>Esc</kbd>
        </div>
        <div className="docs-search-results" role="listbox" aria-label="Search results">
          {!query && <p className="docs-search-empty">Search pages, summaries, and section headings.</p>}
          {query && !results.length && <p className="docs-search-empty">No documentation found for “{query}”.</p>}
          {results.map((result, index) => (
            <button
              key={result.id}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              className={`docs-search-result${index === activeIndex ? " active" : ""}`}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(result.id)}
            >
              <span className="docs-search-result-title">{result.title}</span>
              <span className="docs-search-result-description">{result.description}</span>
            </button>
          ))}
        </div>
        <footer className="docs-search-help"><span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>↵</kbd> Open</span><span><kbd>Esc</kbd> Close</span></footer>
      </section>
    </div>
  );
}

function getDocMeta(doc: ComponentType, fallback: DocMeta): DocMeta {
  return (doc as ComponentType & { meta?: DocMeta }).meta ?? fallback;
}

const docsSections: DocsSection[] = [
  {
    id: "overview",
    label: "Overview",
    component: OverViewDoc,
    meta: getDocMeta(OverViewDoc, { title: "AIRIS Documentation", description: "Learn what AIRIS is and how to get started." }),
  },
  {
    id: "release-notes",
    label: "Release notes",
    component: ReleaseNotesDoc,
    meta: getDocMeta(ReleaseNotesDoc, { title: "Release notes", description: "A concise record of notable AIRIS product updates." }),
  },
  {
    id: "about-airis",
    label: "About Airis",
    component: AboutAirisDoc,
    meta: getDocMeta(AboutAirisDoc, { title: "About Airis", description: "Set up AIRIS and begin your first workflow." }),
  },
  {
    id: "installation",
    label: "Install AIRIS",
    component: InstallationDoc,
    meta: getDocMeta(InstallationDoc, { title: "Install AIRIS", description: "Choose the web or desktop version of AIRIS and prepare your first workspace." }),
  },
  {
    id: "getting-started",
    label: "Getting started",
    component: GettingStartedDoc,
    meta: getDocMeta(GettingStartedDoc, { title: "Get started", description: "Set up AIRIS and begin your first workflow." }),
  },
  {
    id: "tutorial",
    label: "Tutorial",
    component: TutorialDoc,
    meta: getDocMeta(TutorialDoc, { title: "Tutorial", description: "Build something real with AIRIS from scratch." }),
  },
  {
    id: "intro-videos",
    label: "Intro videos",
    component: IntroVideosDoc,
    meta: getDocMeta(IntroVideosDoc, { title: "Intro videos", description: "Short walkthroughs covering the core AIRIS workflows." }),
  },
  {
    id: "how-to-use-agents",
    label: "How to use agents",
    component: HowToUseAgentsDoc,
    meta: getDocMeta(HowToUseAgentsDoc, { title: "How to use agents", description: "Write effective prompts and manage multi-step agent tasks." }),
  },
  {
    id: "features",
    label: "Features",
    component: FeaturesDoc,
    meta: getDocMeta(FeaturesDoc, { title: "Features", description: "Explore the core capabilities of AIRIS." }),
  },
  {
    id: "providers-and-models",
    label: "Providers and models",
    component: ProvidersModelsDoc,
    meta: getDocMeta(ProvidersModelsDoc, { title: "Providers and models", description: "Connect a hosted provider, OpenRouter, Hugging Face, or an OpenAI-compatible local runtime." }),
  },
  {
    id: "workspaces-and-files",
    label: "Workspaces and files",
    component: WorkspacesFilesDoc,
    meta: getDocMeta(WorkspacesFilesDoc, { title: "Workspaces and file access", description: "Open a project safely and manage folder permissions." }),
  },
  {
    id: "plans-and-review",
    label: "Plans and review",
    component: PlansReviewDoc,
    meta: getDocMeta(PlansReviewDoc, { title: "Plans, approvals, and review", description: "Understand AIRIS's review workflow before changes reach your project." }),
  },
  {
    id: "terminal-and-commands",
    label: "Terminal and commands",
    component: TerminalCommandsDoc,
    meta: getDocMeta(TerminalCommandsDoc, { title: "Terminal and commands", description: "Use the AIRIS terminal in a desktop workspace and understand command approvals." }),
  },
  {
    id: "settings-reference",
    label: "Settings reference",
    component: SettingsReferenceDoc,
    meta: getDocMeta(SettingsReferenceDoc, { title: "Settings reference", description: "Find AIRIS provider, model, privacy, editor, and terminal settings." }),
  },
  {
    id: "extensions",
    label: "Extensions and integrations",
    component: ExtensionsDoc,
    meta: getDocMeta(ExtensionsDoc, { title: "Extensions and integrations", description: "Browse available AIRIS extensions and verify local integration requirements." }),
  },
  {
    id: "keyboard-shortcuts",
    label: "Keyboard shortcuts",
    component: KeyboardShortcutsDoc,
    meta: getDocMeta(KeyboardShortcutsDoc, { title: "Keyboard shortcuts", description: "Complete keyboard shortcut reference for AIRIS." }),
  },
  {
    id: "privacy-security",
    label: "Privacy and security",
    component: PrivacySecurityDoc,
    meta: getDocMeta(PrivacySecurityDoc, { title: "Privacy and security", description: "How AIRIS handles your code, keys, and data." }),
  },
  {
    id: "troubleshooting",
    label: "Troubleshooting",
    component: TroubleshootingDoc,
    meta: getDocMeta(TroubleshootingDoc, { title: "Troubleshooting", description: "Resolve common issues and get guidance." }),
  },
  {
    id: "faq",
    label: "FAQ",
    component: FaqDoc,
    meta: getDocMeta(FaqDoc, { title: "FAQ", description: "Quick answers to common questions about AIRIS, provider keys, data, and workspaces." }),
  },
];

const mdxComponents = {
  h1: (props: React.HTMLAttributes<HTMLHeadingElement>) => <h1 className="docs-h1" {...props} />,
  h2: (props: React.HTMLAttributes<HTMLHeadingElement>) => {
    const text = Array.isArray(props.children)
      ? props.children.filter((c) => typeof c === "string").join("")
      : typeof props.children === "string" ? props.children : "";
    const id = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    return <h2 id={id} className="docs-h2" {...props} />;
  },
  h3: (props: React.HTMLAttributes<HTMLHeadingElement>) => {
    const text = Array.isArray(props.children)
      ? props.children.filter((c) => typeof c === "string").join("")
      : typeof props.children === "string" ? props.children : "";
    const id = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    return <h3 id={id} className="docs-h3" {...props} />;
  },
  p: (props: React.HTMLAttributes<HTMLParagraphElement>) => <p className="docs-p" {...props} />,
  ul: (props: React.HTMLAttributes<HTMLUListElement>) => <ul className="docs-list" {...props} />,
  ol: (props: React.HTMLAttributes<HTMLOListElement>) => <ol className="docs-list" {...props} />,
  li: (props: React.HTMLAttributes<HTMLLIElement>) => <li className="docs-list-item" {...props} />,
  a: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a className="docs-link" {...props} />,
  code: (props: React.HTMLAttributes<HTMLElement>) => <code className="docs-code" {...props} />,
  pre: (props: React.HTMLAttributes<HTMLElement>) => <pre className="docs-pre" {...props} />,
  table: (props: React.HTMLAttributes<HTMLTableElement>) => <table className="docs-table" {...props} />,
  th: (props: React.HTMLAttributes<HTMLTableCellElement>) => <th className="docs-th" {...props} />,
  td: (props: React.HTMLAttributes<HTMLTableCellElement>) => <td className="docs-td" {...props} />,
  img: ({ src, alt, title, ...rest }: React.ImgHTMLAttributes<HTMLImageElement>) =>
    <img className="docs-image" loading="lazy" src={src} alt={alt} title={title} {...rest} />,
  DocVideo,
  DocKeyTable,
};

type ThemeMode = "light" | "dark" | "auto";

function getResolvedTheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  const h = new Date().getHours();
  return h >= 6 && h < 18 ? "light" : "dark";
}

function useDocsTheme() {
  const [mode, setMode] = useState<ThemeMode>(() => {
    return (localStorage.getItem("landing-theme-mode") as ThemeMode) || "auto";
  });
  const theme = getResolvedTheme(mode);

  function cycle() {
    const next: ThemeMode = mode === "light" ? "dark" : mode === "dark" ? "auto" : "light";
    setMode(next);
    localStorage.setItem("landing-theme-mode", next);
  }

  return { theme, mode, cycle };
}

function DocsIcon({ name }: { name: DocsCard["icon"] }) {
  switch (name) {
    case "plug":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 3v4" /><path d="M11 7h4" />
          <path d="M8 10h8v4a4 4 0 0 1-4 4h0a4 4 0 0 1-4-4v-4Z" />
          <path d="M10 14v7" /><path d="M14 14v7" />
        </svg>
      );
    case "sparkles":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="m12 3 1.3 4.7L18 9l-4.7 1.3L12 15l-1.3-4.7L6 9l4.7-1.3L12 3Z" />
          <path d="m19 14 0.8 2.2 2.2.8-2.2.8L19 20l-.8-2.2-2.2-.8 2.2-.8L19 14Z" />
          <path d="m5 14 0.8 2.2 2.2.8-2.2.8L5 20l-.8-2.2-2.2-.8 2.2-.8L5 14Z" />
        </svg>
      );
    case "compass":
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="8" />
          <path d="m14.5 9.5-2.3 5.2-5.2 2.3 2.3-5.2 5.2-2.3Z" />
        </svg>
      );
  }
}

function DocsCardGrid({ onNavigate }: { onNavigate: (id: string) => void }) {
  return (
    <div className="docs-card-grid">
      {docsCards.map((card) => (
        <button key={card.title} type="button" className="docs-card" onClick={() => onNavigate(card.targetSection)}>
          <span className="docs-card-icon" aria-hidden="true">
            <DocsIcon name={card.icon} />
          </span>
          <h3 className="docs-card-title">{card.title}</h3>
          <p className="docs-card-desc">{card.description}</p>
        </button>
      ))}
    </div>
  );
}

function GetStartedBanner({ onNavigate }: { onNavigate: (id: string) => void }) {
  return (
    <div className="docs-card-grid">
      <button type="button" className="docs-card-single" onClick={() => onNavigate("getting-started")}>
        <div>
          <h2 className="docs-card-title-h2">Get started with AIRIS agents</h2>
          <p className="docs-card-desc-p">
            Open a workspace, connect a provider, and describe your first task. AIRIS inspects your project,
            proposes a plan, and applies changes once you approve them.
          </p>
          <span className="docs-card-link">Get Started →</span>
        </div>
        <img src={GET_STARTED_IMG} alt="AIRIS agent workspace preview" />
      </button>
    </div>
  );
}

function TableOfContents({ activeSection }: { activeSection: string }) {
  const headings = PAGE_HEADINGS[activeSection] ?? [];
  const [activeId, setActiveId] = useState("");

  useEffect(() => {
    setActiveId("");
    if (!headings.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (visible) setActiveId(visible.target.id);
      },
      { root: null, rootMargin: "0px 0px -60% 0px", threshold: 0 },
    );

    headings.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [activeSection]);

  if (activeSection === "overview" || !headings.length) return null;

  function scrollTo(id: string) {
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <aside className="docs-toc">
      <p className="docs-toc-eyebrow">On this page</p>
      <nav className="docs-toc-nav" aria-label="Page sections">
        {headings.map((h) => (
          <button
            key={h.id}
            type="button"
            onClick={() => scrollTo(h.id)}
            className={`docs-toc-link docs-toc-h${h.level}${activeId === h.id ? " active" : ""}`}
          >
            {h.text}
          </button>
        ))}
      </nav>
    </aside>
  );
}

function DocsSidebar({
  activeSection, expandedGroups, onToggleGroup, themeMode, onToggleTheme, isOpen, onClose,
}: {
  activeSection: string;
  expandedGroups: Record<string, boolean>;
  onToggleGroup: (label: string) => void;
  themeMode: ThemeMode;
  onToggleTheme: () => void;
  isOpen: boolean;
  onClose: () => void;
}) {
  const ThemeIcon = themeMode === "light" ? Sun : themeMode === "dark" ? Moon : Auto;

  return (
    <aside className={`docs-sidebar${isOpen ? " docs-sidebar-open" : ""}`}>
      <div className="docs-sidebar-top">
        <div className="docs-brand-lockup">
          <Link className="docs-brand" to="/">AIRIS</Link>
          <span className="docs-brand-caption">Documentation</span>
        </div>
        <div className="docs-sidebar-top-actions">
          <button
            type="button"
            className="btn-theme-toggle"
            onClick={onToggleTheme}
            title={`Theme: ${themeMode}`}
            aria-label={`Change theme. Current theme: ${themeMode}`}
          >
            <ThemeIcon width={16} height={16} />
          </button>
          <button type="button" className="docs-sidebar-close" onClick={onClose} aria-label="Close navigation">✕</button>
        </div>
      </div>
      <nav className="docs-nav" aria-label="Docs sections">
        {docsGroups.map((group) => {
          const isExpanded = expandedGroups[group.label] ?? true;
          return (
            <div key={group.label} className="docs-nav-group">
              <button
                type="button"
                className="docs-nav-group-toggle"
                onClick={() => onToggleGroup(group.label)}
                aria-expanded={isExpanded}
              >
                <span className={`docs-nav-group-chevron${isExpanded ? " is-expanded" : ""}`} aria-hidden="true" />
                <span>{group.label}</span>
              </button>
              {isExpanded && (
                <div className="docs-nav-group-items">
                  {group.items.map((item) => (
                    <Link
                      key={item.id}
                      to={`/docs/${item.id}`}
                      className={`docs-nav-item${activeSection === item.id ? " active" : ""}`}
                      aria-current={activeSection === item.id ? "page" : undefined}
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      <div className="docs-sidebar-footer">
        <span>AIRIS Documentation</span>
        <span className="docs-sidebar-version">v{DOCS_VERSION}</span>
      </div>
    </aside>
  );
}

function DocsFooter() {
  return (
    <footer className="docs-footer">
      <div className="docs-footer-help">
        <p className="docs-footer-help-label">Still need help?</p>
        <div className="docs-footer-help-links">
          <a href="https://github.com/osimuka/iris/discussions" target="_blank" rel="noopener noreferrer" className="docs-footer-help-btn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            Ask the community
          </a>
          <a href="https://github.com/osimuka/iris/issues/new?template=feature_request.md" target="_blank" rel="noopener noreferrer" className="docs-footer-help-btn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
            Request a feature
          </a>
          <a href="https://github.com/osimuka/iris/issues/new?template=bug_report.md" target="_blank" rel="noopener noreferrer" className="docs-footer-help-btn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            Report an issue
          </a>
        </div>
      </div>

      <div className="docs-footer-social">
        <a href="https://github.com/osimuka/iris" target="_blank" rel="noopener noreferrer" className="docs-footer-social-link" title="AIRIS on GitHub">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
          </svg>
        </a>
        <a href="https://x.com/airis_dev" target="_blank" rel="noopener noreferrer" className="docs-footer-social-link" title="Follow on X">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.746l7.73-8.835L1.254 2.25H8.08l4.253 5.622 5.911-5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
          </svg>
        </a>
        <a href="https://www.youtube.com/@airis_dev" target="_blank" rel="noopener noreferrer" className="docs-footer-social-link" title="AIRIS on YouTube">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
          </svg>
        </a>
        <a href="https://linkedin.com/company/airis-dev" target="_blank" rel="noopener noreferrer" className="docs-footer-social-link" title="AIRIS on LinkedIn">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
          </svg>
        </a>
      </div>

      <div className="docs-footer-bottom">
        <span>© {new Date().getFullYear()} AIRIS · Built by Uka Osim</span>
        <div className="docs-footer-bottom-links">
          <a href="/docs/privacy-security">Privacy</a>
          <a href="https://github.com/osimuka/iris/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">License</a>
          <a href="https://github.com/osimuka/iris" target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
      </div>
    </footer>
  );
}

function DocsPageTools({ activeSection }: { activeSection: string }) {
  const [vote, setVote] = useState<"yes" | "no" | null>(null);
  const sourceUrl = `https://github.com/osimuka/iris/edit/main/src/docs/${DOC_SOURCE_FILES[activeSection]}`;
  const reportUrl = `https://github.com/osimuka/iris/issues/new?title=${encodeURIComponent(`Docs: ${activeSection}`)}&labels=documentation`;

  return (
    <section className="docs-page-tools" aria-label="Documentation page tools">
      <div className="docs-page-meta">
        <span>AIRIS {DOCS_VERSION}</span>
        <span>·</span>
        <span>Last reviewed Oct 9, 2026</span>
      </div>
      <div className="docs-page-tools-actions">
        <a href={sourceUrl} target="_blank" rel="noopener noreferrer">Edit this page</a>
        <a href={reportUrl} target="_blank" rel="noopener noreferrer">Report a docs issue</a>
      </div>
      <div className="docs-feedback">
        <span>Was this page helpful?</span>
        <button type="button" className={vote === "yes" ? "active" : ""} onClick={() => setVote("yes")}>Yes</button>
        <button type="button" className={vote === "no" ? "active" : ""} onClick={() => setVote("no")}>No</button>
        {vote && <span className="docs-feedback-thanks">Thanks for the feedback.</span>}
      </div>
    </section>
  );
}

/* ── Pagination ──────────────────────────────────────────────────────────── */
function DocsPagination({ activeSection }: { activeSection: string }) {
  const currentIndex = NAV_ORDER.indexOf(activeSection);
  const prevId = currentIndex > 0 ? NAV_ORDER[currentIndex - 1] : null;
  const nextId = currentIndex < NAV_ORDER.length - 1 ? NAV_ORDER[currentIndex + 1] : null;

  const getLabel = (id: string) =>
    docsSections.find((s) => s.id === id)?.label ?? id;

  if (!prevId && !nextId) return null;

  return (
    <nav className="docs-pagination" aria-label="Page navigation">
      {prevId ? (
        <Link to={`/docs/${prevId}`} className="docs-pagination-btn prev">
          <span className="docs-pagination-arrow">←</span>
          <span className="docs-pagination-label">Previous</span>
          <span className="docs-pagination-title">{getLabel(prevId)}</span>
        </Link>
      ) : <span />}

      {nextId ? (
        <Link to={`/docs/${nextId}`} className="docs-pagination-btn next">
          <span className="docs-pagination-arrow">→</span>
          <span className="docs-pagination-label">Next</span>
          <span className="docs-pagination-title">{getLabel(nextId)}</span>
        </Link>
      ) : <span />}
    </nav>
  );
}

export default function Docs() {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const { theme, mode, cycle } = useDocsTheme();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);


  const activeSection = useMemo(() => {
    const found = docsSections.find((s) => s.id === section);
    return found ? section! : "overview";
  }, [section]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [activeSection]);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(docsGroups.map((g) => [g.label, true])),
  );

  const activeDoc = useMemo(
    () => docsSections.find((s) => s.id === activeSection) ?? docsSections[0],
    [activeSection],
  );
  const ActiveComponent = activeDoc.component as ComponentType<{ components?: typeof mdxComponents }>;
  const searchDocuments = useMemo<SearchDocument[]>(
    () => docsSections.map((doc) => ({
      id: doc.id,
      title: doc.meta.title,
      description: doc.meta.description,
      headings: (PAGE_HEADINGS[doc.id] ?? []).map((heading) => heading.text),
    })),
    [],
  );

  // The document is the scroll container for Docs routes.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [activeSection]);

  // This is deliberately scoped to Docs, so it does not affect the editor's
  // own keyboard shortcuts. Cmd+K is standard for command-palette search.
  useEffect(() => {
    function onGlobalKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === "Escape") setSearchOpen(false);
    }
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, []);

  function navigateTo(id: string) { navigate(`/docs/${id}`); }
  function toggleGroup(label: string) {
    setExpandedGroups((c) => ({ ...c, [label]: !c[label] }));
  }

  return (
    <div className="docs-shell" data-theme={theme}>
      <div className="docs-mobile-header">
        <button
          type="button"
          className="docs-mobile-menu-btn"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
        <Link className="docs-brand" to="/">AIRIS</Link>
      </div>

      {mobileNavOpen && (
        <div className="docs-sidebar-overlay" onClick={() => setMobileNavOpen(false)} />
      )}
      <DocsSidebar
        activeSection={activeSection}
        expandedGroups={expandedGroups}
        onToggleGroup={toggleGroup}
        themeMode={mode}
        onToggleTheme={cycle}
        isOpen={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
      />

      <main className="docs-content">
        <header className="docs-header">
          <div className="docs-header-topline">
            <p className="docs-eyebrow">Documentation</p>
            <button type="button" className="docs-search-trigger" onClick={() => setSearchOpen(true)}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>
              Search docs <kbd>{navigator.platform.includes("Mac") ? "⌘K" : "Ctrl K"}</kbd>
            </button>
          </div>
          <h1>{activeDoc.meta.title}</h1>
          <p>{activeDoc.meta.description}</p>
        </header>

        {activeSection === "overview" && (
          <DocsCardGrid onNavigate={navigateTo} />
        )}

        <div className={`docs-layout${activeSection === "overview" ? " docs-layout-full" : ""}`}>
          <div className="docs-article">
            {activeSection === "overview" && <GetStartedBanner onNavigate={navigateTo} />}

            <MDXProvider components={mdxComponents}>
              <ActiveComponent components={mdxComponents} />
            </MDXProvider>

            <DocsPagination activeSection={activeSection} />
            <DocsPageTools activeSection={activeSection} />
          </div>

          <TableOfContents activeSection={activeSection} />
        </div>

        <DocsFooter />
      </main>
      <DocsSearch open={searchOpen} onClose={() => setSearchOpen(false)} documents={searchDocuments} onNavigate={navigateTo} />
    </div>
  );
}
