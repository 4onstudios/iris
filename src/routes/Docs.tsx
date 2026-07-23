import React, { useEffect, useMemo, useState, type ComponentType } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { MDXProvider } from "@mdx-js/react";
import { Sun, Moon, Auto } from "../components/icons";
import { DocVideo, DocKeyTable, FeatureGrid, StepList, DashboardTabs, PlatformCompare, ShortcutPage, PromptExample, CalloutBox, SlashCommandTable, IssueAccordion, TutorialStep, PlatformTabs } from "../components/DocsComponents";

export { DocVideo, DocKeyTable, FeatureGrid, StepList, DashboardTabs, PlatformCompare, ShortcutPage, PromptExample, CalloutBox, SlashCommandTable, IssueAccordion, TutorialStep, PlatformTabs };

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

import "../styles/Docs.css";

const GET_STARTED_IMG = "/images/theModel.png";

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
  { label: "OVERVIEW", items: [{ id: "overview", label: "Overview" }] },
  {
    label: "GET STARTED",
    items: [
      { id: "about-airis", label: "About Airis" },
      { id: "getting-started", label: "Getting started" },
      { id: "tutorial", label: "Tutorial" },
      { id: "intro-videos", label: "Intro videos" },
    ],
  },
  {
    label: "AGENTS",
    items: [
      { id: "how-to-use-agents", label: "How to use agents" },
      { id: "troubleshooting", label: "Troubleshooting" },
    ],
  },
  {
    label: "REFERENCE",
    items: [
      { id: "features", label: "Features" },
      { id: "keyboard-shortcuts", label: "Keyboard shortcuts" },
      { id: "privacy-security", label: "Privacy and security" },
    ],
  },
];

// flat ordered list for prev/next
const NAV_ORDER = docsGroups.flatMap((g) => g.items.map((i) => i.id));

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
    id: "about-airis",
    label: "About Airis",
    component: AboutAirisDoc,
    meta: getDocMeta(AboutAirisDoc, { title: "About Airis", description: "Set up AIRIS and begin your first workflow." }),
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
];

const mdxComponents = {
  h1: (props: React.HTMLAttributes<HTMLHeadingElement>) => <h1 className="docs-h1" {...props} />,
  h2: (props: React.HTMLAttributes<HTMLHeadingElement>) => {
    const text = typeof props.children === "string" ? props.children : "";
    const id = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    return <h2 id={id} className="docs-h2" {...props} />;
  },
  h3: (props: React.HTMLAttributes<HTMLHeadingElement>) => <h3 className="docs-h3" {...props} />,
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

/* ── Theme hook — reads/writes same key as Landing ───────────────────────── */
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

/* ── Icons ───────────────────────────────────────────────────────────────── */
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

/* ── Subcomponents ───────────────────────────────────────────────────────── */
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
  const [headings, setHeadings] = useState<{ id: string; text: string }[]>([]);
  const [activeId, setActiveId] = useState("");

  useEffect(() => {
    const article = document.querySelector(".docs-article");
    if (!article) return;

    const elements = Array.from(article.querySelectorAll("h2[id]")) as HTMLElement[];
    setHeadings(elements.map((el) => ({ id: el.id, text: el.textContent?.trim() ?? "" })));

    if (!elements.length) { setActiveId(""); return; }

    const observer = new IntersectionObserver(
      (entries) => { const v = entries.find((e) => e.isIntersecting); if (v) setActiveId(v.target.id); },
      { rootMargin: "0px 0px -70% 0px" },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [activeSection]);

  if (!headings.length) return null;

  return (
    <aside className="docs-toc">
      <p className="docs-toc-eyebrow">On this page</p>
      <nav className="docs-toc-nav" aria-label="Page sections">
        {headings.map((h) => (
          <a key={h.id} href={`#${h.id}`} className={`docs-toc-link${activeId === h.id ? " active" : ""}`}>
            {h.text}
          </a>
        ))}
      </nav>
    </aside>
  );
}

function DocsSidebar({
  activeSection, expandedGroups, onToggleGroup, themeMode, onToggleTheme,
}: {
  activeSection: string;
  expandedGroups: Record<string, boolean>;
  onToggleGroup: (label: string) => void;
  themeMode: ThemeMode;
  onToggleTheme: () => void;
}) {
  const ThemeIcon = themeMode === "light" ? Sun : themeMode === "dark" ? Moon : Auto;

  return (
    <aside className="docs-sidebar">
      <div className="docs-sidebar-top">
        <Link className="docs-brand" to="/">AIRIS</Link>
        <button className="btn-theme-toggle" onClick={onToggleTheme} title={`Theme: ${themeMode}`}>
          <ThemeIcon width={16} height={16} />
        </button>
      </div>

      <nav className="docs-nav" aria-label="Docs sections">
        {docsGroups.map((group) => {
          const isExpanded = expandedGroups[group.label] ?? true;
          return (
            <div key={group.label} className="docs-nav-group">
              <button type="button" className="docs-nav-group-toggle" onClick={() => onToggleGroup(group.label)}>
                <span className="docs-nav-group-chevron">{isExpanded ? "▾" : "▸"}</span>
                <span>{group.label}</span>
              </button>
              {isExpanded && (
                <div className="docs-nav-group-items">
                  {group.items.map((item) => (
                    <Link
                      key={item.id}
                      to={`/docs/${item.id}`}
                      className={`docs-nav-item${activeSection === item.id ? " active" : ""}`}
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
    </aside>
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

/* ── Main component ──────────────────────────────────────────────────────── */
export default function Docs() {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const { theme, mode, cycle } = useDocsTheme();

  const activeSection = useMemo(() => {
    const found = docsSections.find((s) => s.id === section);
    return found ? section! : "overview";
  }, [section]);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(docsGroups.map((g) => [g.label, true])),
  );

  const activeDoc = useMemo(
    () => docsSections.find((s) => s.id === activeSection) ?? docsSections[0],
    [activeSection],
  );
  const ActiveComponent = activeDoc.component;

  // scroll to top on page change
  useEffect(() => { window.scrollTo({ top: 0, behavior: "smooth" }); }, [activeSection]);

  function navigateTo(id: string) { navigate(`/docs/${id}`); }
  function toggleGroup(label: string) {
    setExpandedGroups((c) => ({ ...c, [label]: !c[label] }));
  }

  return (
    <div className="docs-shell" data-theme={theme}>
      <DocsSidebar
        activeSection={activeSection}
        expandedGroups={expandedGroups}
        onToggleGroup={toggleGroup}
        themeMode={mode}
        onToggleTheme={cycle}
      />

      <main className="docs-content">
        <header className="docs-header">
          <p className="docs-eyebrow">Documentation</p>
          <h1>{activeDoc.meta.title}</h1>
          <p>{activeDoc.meta.description}</p>
        </header>

        {activeSection === "overview" && (
          <DocsCardGrid onNavigate={navigateTo} />
        )}

        <div className="docs-layout">
          <div className="docs-article">
            {activeSection === "overview" && <GetStartedBanner onNavigate={navigateTo} />}
            {activeSection === "getting-started" && (
              <img src="/docs/main.png" alt="AIRIS workspace" className="docs-image" loading="lazy" />
            )}

            <MDXProvider components={mdxComponents}>
              <ActiveComponent />
            </MDXProvider>

            <DocsPagination activeSection={activeSection} />
          </div>

          <TableOfContents activeSection={activeSection} />
        </div>
      </main>
    </div>
  );
}
