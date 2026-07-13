import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MDXProvider } from "@mdx-js/react";
import IntroDoc from "../docs/0.intro.mdx";
import GettingStartedDoc from "../docs/1.getting-started.mdx";
import FeaturesDoc from "../docs/2.features.mdx";
import TroubleshootingDoc from "../docs/3.troubleshooting.mdx";
import "../styles/Docs.css";

const mdxComponents = {
  h1: (props: React.HTMLAttributes<HTMLHeadingElement>) => <h1 className="docs-h1" {...props} />,
  h2: (props: React.HTMLAttributes<HTMLHeadingElement>) => <h2 className="docs-h2" {...props} />,
  h3: (props: React.HTMLAttributes<HTMLHeadingElement>) => <h3 className="docs-h3" {...props} />,
  p: (props: React.HTMLAttributes<HTMLParagraphElement>) => <p className="docs-p" {...props} />,
  ul: (props: React.HTMLAttributes<HTMLUListElement>) => <ul className="docs-list" {...props} />,
  ol: (props: React.HTMLAttributes<HTMLOListElement>) => <ol className="docs-list" {...props} />,
  li: (props: React.HTMLAttributes<HTMLLIElement>) => <li className="docs-list-item" {...props} />,
  a: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a className="docs-link" {...props} />,
  code: (props: React.HTMLAttributes<HTMLElement>) => <code className="docs-code" {...props} />,
  pre: (props: React.HTMLAttributes<HTMLElement>) => <pre className="docs-pre" {...props} />,
};

const docsSections = [
  { id: "overview", label: "Overview", component: IntroDoc },
  { id: "getting-started", label: "Getting started", component: GettingStartedDoc },
  { id: "features", label: "Features", component: FeaturesDoc },
  { id: "troubleshooting", label: "Troubleshooting", component: TroubleshootingDoc },
] as const;

export default function Docs() {
  const [activeSection, setActiveSection] = useState<(typeof docsSections)[number]["id"]>("overview");

  const ActiveComponent = useMemo(
    () => docsSections.find((section) => section.id === activeSection)?.component ?? IntroDoc,
    [activeSection],
  );

  return (
    <div className="docs-shell">
      <aside className="docs-sidebar">
        <Link className="docs-brand" to="/">
          AIRIS
        </Link>
        <nav className="docs-nav" aria-label="Docs sections">
          {docsSections.map((section) => (
            <button
              key={section.id}
              type="button"
              className={`docs-nav-item${activeSection === section.id ? " active" : ""}`}
              onClick={() => setActiveSection(section.id)}
            >
              {section.label}
            </button>
          ))}
        </nav>
      </aside>

      <main className="docs-content">
        <header className="docs-header">
          <p className="docs-eyebrow">Documentation</p>
          <h1>Build with AIRIS, your way.</h1>
          <p>
            This starter docs experience uses MDX so you can mix documentation, code,
            and lightweight UI without leaving the content file.
          </p>
        </header>

        <MDXProvider components={mdxComponents}>
          <ActiveComponent />
        </MDXProvider>
      </main>
    </div>
  );
}
