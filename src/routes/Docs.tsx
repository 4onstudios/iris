import React, { useEffect, useMemo, useState, type ComponentType } from "react";
import { Link } from "react-router-dom";
import { MDXProvider } from "@mdx-js/react";
import OverViewDoc from "../docs/0.overview.mdx";
import GettingStartedDoc from "../docs/1.getting-started.mdx";
import FeaturesDoc from "../docs/2.features.mdx";
import TroubleshootingDoc from "../docs/3.troubleshooting.mdx";
import "../styles/Docs.css";

const getStartedImg = "/images/modelss.png";

type DocsCard = {
  icon: "compass" | "plug" | "sparkles";
  title: string;
  description: string;
  targetSection: string;
};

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

function DocsIcon({ name }: { name: DocsCard["icon"] }) {
  switch (name) {
    case "plug":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 3v4" />
          <path d="M11 7h4" />
          <path d="M8 10h8v4a4 4 0 0 1-4 4h0a4 4 0 0 1-4-4v-4Z" />
          <path d="M10 14v7" />
          <path d="M14 14v7" />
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
        <button
          key={card.title}
          type="button"
          className="docs-card"
          onClick={() => onNavigate(card.targetSection)}
        >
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

const introMeta = (OverViewDoc as typeof OverViewDoc & { meta?: { title: string; description: string } }).meta ?? {
  title: "AIRIS Documentation",
  description: "Learn what AIRIS is and how to get started.",
};
const gettingStartedMeta = (GettingStartedDoc as typeof GettingStartedDoc & { meta?: { title: string; description: string } }).meta ?? {
  title: "Get started",
  description: "Set up AIRIS and begin your first workflow.",
};
const featuresMeta = (FeaturesDoc as typeof FeaturesDoc & { meta?: { title: string; description: string } }).meta ?? {
  title: "Features",
  description: "Explore the core capabilities of AIRIS.",
};
const troubleshootingMeta = (TroubleshootingDoc as typeof TroubleshootingDoc & { meta?: { title: string; description: string } }).meta ?? {
  title: "Troubleshooting",
  description: "Resolve common issues and get guidance.",
};

const docsGroups = [
  { label: "OVERVIEW", items: [{ id: "overview", label: "Overview" }] },
  {
    label: "GET STARTED", items: [
      { id: "getting-started", label: "Getting started" },
      { id: "tutorial", label: "Tutorial" },
      { id: "intro-videos", label: "Intro Videos" },
    ]
  },
  {
    label: "AGENTS", items: [
      { id: "how-to-use", label: "How to Use Agents" },
      { id: "troubleshooting", label: "Troubleshooting" },
    ]
  },
  {
    label: "REFERENCE", items: [
      { id: "features", label: "Features" },
      { id: "troubleshooting", label: "Troubleshooting" },
    ]
  },
];

const mdxComponents = {
  h1: (props: React.HTMLAttributes<HTMLHeadingElement>) => <h1 className="docs-h1" {...props} />,
  h2: (props: React.HTMLAttributes<HTMLHeadingElement>) => {
    const children = props.children;
    const text = typeof children === "string" ? children : "";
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
};

type DocsSection = {
  id: string;
  label: string;
  component: ComponentType;
  meta: {
    title: string;
    description: string;
  };
};

const docsSections: DocsSection[] = [
  { id: "overview", label: "Overview", component: OverViewDoc, meta: introMeta },
  { id: "getting-started", label: "Getting started", component: GettingStartedDoc, meta: gettingStartedMeta },
  { id: "features", label: "Features", component: FeaturesDoc, meta: featuresMeta },
  { id: "troubleshooting", label: "Troubleshooting", component: TroubleshootingDoc, meta: troubleshootingMeta },
];

function TableOfContents({ activeSection }: { activeSection: string }) {
  const [headings, setHeadings] = useState<{ id: string; text: string }[]>([]);
  const [activeId, setActiveId] = useState("");

  useEffect(() => {
    const article = document.querySelector(".docs-article");
    if (!article) return;

    const elements = Array.from(article.querySelectorAll("h2[id]")) as HTMLElement[];
    const nextHeadings = elements.map((element) => ({
      id: element.id,
      text: element.textContent?.trim() ?? "",
    }));

    setHeadings(nextHeadings);

    if (!nextHeadings.length) {
      setActiveId("");
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) {
          setActiveId(visible.target.id);
        }
      },
      { rootMargin: "0px 0px -70% 0px" },
    );

    elements.forEach((element) => observer.observe(element));

    return () => observer.disconnect();
  }, [activeSection]);

  if (!headings.length) return null;

  return (
    <aside className="docs-toc">
      <p className="docs-toc-eyebrow">On this page</p>
      <nav className="docs-toc-nav" aria-label="Page sections">
        {headings.map((heading) => (
          <a
            key={heading.id}
            href={`#${heading.id}`}
            className={`docs-toc-link${activeId === heading.id ? " active" : ""}`}
          >
            {heading.text}
          </a>
        ))}
      </nav>
    </aside>
  );
}

export default function Docs() {
  const [activeSection, setActiveSection] = useState("overview");
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    docsGroups.forEach((group) => {
      initial[group.label] = group.label === "OVERVIEW";
    });
    return initial;
  });

  const activeDoc = useMemo(
    () => docsSections.find((section) => section.id === activeSection) ?? docsSections[0],
    [activeSection],
  );

  const ActiveComponent = activeDoc.component;
  const activeMeta = activeDoc.meta;

  return (
    <div className="docs-shell">
      <aside className="docs-sidebar">
        <Link className="docs-brand" to="/">
          AIRIS
        </Link>
        <nav className="docs-nav" aria-label="Docs sections">
          {docsGroups.map((group) => {
            const isExpanded = expandedGroups[group.label] ?? true;

            return (
              <div key={group.label} className="docs-nav-group">
                <button
                  type="button"
                  className="docs-nav-group-toggle"
                  onClick={() =>
                    setExpandedGroups((current) => ({
                      ...current,
                      [group.label]: !current[group.label],
                    }))
                  }
                >
                  <span className="docs-nav-group-chevron">{isExpanded ? "▾" : "▸"}</span>
                  <span>{group.label}</span>
                </button>

                {isExpanded && (
                  <div className="docs-nav-group-items">
                    {group.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`docs-nav-item${activeSection === item.id ? " active" : ""}`}
                        onClick={() => setActiveSection(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </aside>

      <main className="docs-content">
        <header className="docs-header">
          <p className="docs-eyebrow">Documentation</p>
          <h1>{activeMeta.title}</h1>
          <p>{activeMeta.description}</p>
        </header>

        <div className="docs-card-grid">
          <button
            type="button"
            className="docs-card-single"
          // onClick={() => onNavigate(card.targetSection)}
          >
            <div>
              <h2 className="docs-card-title-h2">Get started with AIRIS agents</h2>
              <p className="docs-card-desc-p">
                Open a workspace, connect a provider, and describe your first task.
                AIRIS inspects your project, proposes a plan, and applies changes
                once you approve them.
              </p>
              <a href="">
                <p className="docs-card-link">
                  Get Started ->
                </p>
              </a>
            </div>
            <div>
              <img
                src={getStartedImg}
                alt=""
                className="object-contain object-right"
              />
            </div>
          </button>

        </div>

        {activeSection === "overview" && (
          <DocsCardGrid onNavigate={setActiveSection} />
        )}

        <div className="docs-layout">
          <div className="docs-article">
            <MDXProvider components={mdxComponents}>
              <ActiveComponent />
            </MDXProvider>
          </div>

          <TableOfContents activeSection={activeSection} />
        </div>
      </main>
    </div>
  );
}
