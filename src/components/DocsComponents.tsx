import React, { useState } from "react";
import {
  WorkflowIcon,
  Code2Icon,
  RouteIcon,
  TrendingDownIcon,
  ActivityIcon,
  ShieldCheckIcon,
} from "./icons/FeatureIcons";

export function DocVideo({ src, poster }: { src: string; poster?: string }) {
  return (
    <div className="docs-video-wrap">
      <video className="docs-video" src={src} poster={poster} controls playsInline preload="metadata" />
    </div>
  );
}

type KeyRow = { key: string; provider: string; description?: string };

export function DocKeyTable({ rows }: { rows: KeyRow[] }) {
  const [active, setActive] = useState(0);
  const row = rows[active];
  const hasDesc = rows.some((r) => r.description);
  return (
    <div className="docs-keytable-wrap">
      <div className="docs-keytable-tabs" role="tablist">
        {rows.map((r, i) => (
          <button key={i} role="tab" aria-selected={active === i}
            className={`docs-keytable-tab${active === i ? " active" : ""}`}
            onClick={() => setActive(i)}>
            {r.provider}
          </button>
        ))}
      </div>
      <div className="docs-keytable-panel">
        <div className="docs-keytable-row">
          <span className="docs-keytable-label">Setting</span>
          <code className="docs-code docs-keytable-key">{row.key}</code>
        </div>
        <div className="docs-keytable-row">
          <span className="docs-keytable-label">Provider</span>
          <span className="docs-keytable-value">{row.provider}</span>
        </div>
        {hasDesc && row.description && (
          <div className="docs-keytable-row">
            <span className="docs-keytable-label">Notes</span>
            <span className="docs-keytable-value">{row.description}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── FeatureGrid ─────────────────────────────────────────────────────────── */
type IconComponent = React.ComponentType<{ width?: number; height?: number; color?: string }>;
type FeatureItem = { Icon: IconComponent; title: string; body: string };

export const DOCS_FEATURE_ITEMS: FeatureItem[] = [
  { Icon: WorkflowIcon, title: "Agentic workflows", body: "Plan-then-execute loop with diff review and explicit approval before any file is touched." },
  { Icon: Code2Icon, title: "LSP integration", body: "Go-to-definition, find references, symbol lookup, and diagnostics from your workspace language server." },
  { Icon: RouteIcon, title: "Knowledge graph", body: "Indexes functions, classes, imports, and relationships to select only relevant context per request." },
  { Icon: TrendingDownIcon, title: "Token optimization", body: "LRU cache and smart context selection cut token usage by 70–90% compared to sending full files." },
  { Icon: ActivityIcon, title: "Observability dashboard", body: "Real-time metrics, event stream, agent activity timeline, and exportable logs — all in one panel." },
  { Icon: ShieldCheckIcon, title: "Privacy-first BYOK", body: "Your keys, your provider, your billing. No code or keys ever touch AIRIS servers." },
];

export function FeatureGrid({ items = DOCS_FEATURE_ITEMS }: { items?: FeatureItem[] }) {
  return (
    <div className="docs-feature-grid">
      {items.map((item) => (
        <div key={item.title} className="docs-feature-card">
          <span className="docs-feature-icon" aria-hidden="true">
            <item.Icon width={18} height={18} />
          </span>
          <h3 className="docs-feature-title">{item.title}</h3>
          <p className="docs-feature-body">{item.body}</p>
        </div>
      ))}
    </div>
  );
}

const workflowSteps = [
  ["1", "Describe", "State the outcome"],
  ["2", "Inspect", "Read relevant code"],
  ["3", "Plan", "Review the approach"],
  ["4", "Approve", "Confirm the change"],
  ["5", "Verify", "Inspect the result"],
] as const;

export function WorkflowDiagram() {
  return (
    <figure className="docs-workflow-diagram" aria-labelledby="workflow-diagram-caption">
      <div className="docs-workflow-diagram-flow">
        {workflowSteps.map(([number, title, detail], index) => (
          <React.Fragment key={number}>
            <div className="docs-workflow-diagram-step">
              <span className="docs-workflow-diagram-number">{number}</span>
              <strong>{title}</strong>
              <span>{detail}</span>
            </div>
            {index < workflowSteps.length - 1 && <span className="docs-workflow-diagram-arrow" aria-hidden="true">→</span>}
          </React.Fragment>
        ))}
      </div>
      <figcaption id="workflow-diagram-caption">The AIRIS workflow keeps you in control at every decision point.</figcaption>
    </figure>
  );
}

export function PrivacyBoundaryDiagram() {
  return (
    <figure className="docs-privacy-diagram" aria-labelledby="privacy-diagram-caption">
      <div className="docs-privacy-zone docs-privacy-zone-local">
        <span className="docs-privacy-zone-label">Your device</span>
        <strong>Workspace, keys, graph, and chat history</strong>
        <span>Stored locally in your browser or desktop app.</span>
      </div>
      <div className="docs-privacy-diagram-connection" aria-hidden="true">
        <span>Selected task context</span>
        <i>→</i>
      </div>
      <div className="docs-privacy-zone docs-privacy-zone-provider">
        <span className="docs-privacy-zone-label">Your model provider</span>
        <strong>OpenAI, Anthropic, Google, or local runtime</strong>
        <span>Receives only the request you send for that task.</span>
      </div>
      <figcaption id="privacy-diagram-caption">AIRIS has no intermediary server: requests go directly from your device to the provider you choose.</figcaption>
    </figure>
  );
}

type Step = { label: string; detail?: string };

export function StepList({ steps }: { steps: Step[] }) {
  return (
    <ol className="docs-steplist">
      {steps.map((s, i) => (
        <li key={i} className="docs-steplist-item">
          <span className="docs-steplist-num">{i + 1}</span>
          <div className="docs-steplist-content">
            <span className="docs-steplist-label">{s.label}</span>
            {s.detail && <span className="docs-steplist-detail">{s.detail}</span>}
          </div>
        </li>
      ))}
    </ol>
  );
}

type DashPanel = { label: string; shortcut?: string; description: string; bullets: string[] };

export function DashboardTabs({ panels }: { panels: DashPanel[] }) {
  const [active, setActive] = useState(0);
  const panel = panels[active];
  return (
    <div className="docs-dashtabs-wrap">
      <div className="docs-dashtabs-bar" role="tablist">
        {panels.map((p, i) => (
          <button key={i} role="tab" aria-selected={active === i}
            className={`docs-dashtabs-tab${active === i ? " active" : ""}`}
            onClick={() => setActive(i)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="docs-dashtabs-panel">
        <p className="docs-dashtabs-desc">{panel.description}</p>
        <ul className="docs-dashtabs-bullets">
          {panel.bullets.map((b, i) => <li key={i}>{b}</li>)}
        </ul>
        {panel.shortcut && (
          <p className="docs-dashtabs-shortcut">
            Open with <kbd className="docs-kbd">{panel.shortcut}</kbd>
          </p>
        )}
      </div>
    </div>
  );
}

type CompareRow = { feature: string; web: string; desktop: string };

export function PlatformCompare({ rows }: { rows: CompareRow[] }) {
  return (
    <div className="docs-platform-wrap">
      <table className="docs-platform-table">
        <thead>
          <tr>
            <th></th>
            <th>
              <span className="docs-platform-badge web">Web</span>
            </th>
            <th>
              <span className="docs-platform-badge desktop">Desktop</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.feature}>
              <td className="docs-platform-feature">{row.feature}</td>
              <td>{row.web}</td>
              <td>{row.desktop}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type IssueFix = { text: string; code?: string };
type Issue = { symptom: string; fixes: IssueFix[] };
type IssueGroup = { label: string; issues: Issue[] };

export function IssueAccordion({ groups }: { groups: IssueGroup[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (key: string) => setOpen(open === key ? null : key);
  return (
    <div className="docs-issue-wrap">
      {groups.map((group) => (
        <div key={group.label} className="docs-issue-group">
          <p className="docs-issue-group-label">{group.label}</p>
          {group.issues.map((issue, i) => {
            const key = `${group.label}-${i}`;
            const isOpen = open === key;
            return (
              <div key={key} className={`docs-issue-card${isOpen ? " open" : ""}`}>
                <button className="docs-issue-symptom" onClick={() => toggle(key)}>
                  <span className="docs-issue-icon">{isOpen ? "−" : "+"}</span>
                  <span>{issue.symptom}</span>
                </button>
                {isOpen && (
                  <div className="docs-issue-fixes">
                    {issue.fixes.map((fix, j) => (
                      <div key={j} className="docs-issue-fix">
                        <span className="docs-issue-fix-dot" />
                        <div className="docs-issue-fix-content">
                          <span className="docs-issue-fix-text">{fix.text}</span>
                          {fix.code && <pre className="docs-issue-fix-code">{fix.code}</pre>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

type TutorialStepProps = {
  num: number;
  title: string;
  children: React.ReactNode;
};

export function TutorialStep({ num, title, children }: TutorialStepProps) {
  return (
    <div className="docs-tutorial-step">
      <div className="docs-tutorial-step-header">
        <span className="docs-tutorial-step-num">{num}</span>
        <h3 className="docs-tutorial-step-title">{title}</h3>
      </div>
      <div className="docs-tutorial-step-body">{children}</div>
    </div>
  );
}

type PlatformTab = { label: string; children: React.ReactNode };

export function PlatformTabs({ tabs }: { tabs: PlatformTab[] }) {
  const [active, setActive] = useState(0);
  return (
    <div className="docs-ptabs-wrap">
      <div className="docs-ptabs-bar" role="tablist">
        {tabs.map((t, i) => (
          <button key={i} role="tab" aria-selected={active === i}
            className={`docs-ptabs-tab${active === i ? " active" : ""}`}
            onClick={() => setActive(i)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="docs-ptabs-panel">{tabs[active].children}</div>
    </div>
  );
}

type PromptVariant = { label: string; tone: "good" | "bad"; prompt: string; note?: string };

export function PromptExample({ variants }: { variants: PromptVariant[] }) {
  return (
    <div className="docs-prompt-examples">
      {variants.map((v, i) => (
        <div key={i} className={`docs-prompt-card docs-prompt-${v.tone}`}>
          <div className="docs-prompt-header">
            <span className={`docs-prompt-badge docs-prompt-badge-${v.tone}`}>
              {v.tone === "good" ? "✓ Effective" : "✗ Less effective"}
            </span>
          </div>
          <pre className="docs-prompt-text">{v.prompt}</pre>
          {v.note && <p className="docs-prompt-note">{v.note}</p>}
        </div>
      ))}
    </div>
  );
}

type CalloutTone = "tip" | "warning" | "info";

export function CalloutBox({ tone = "tip", children }: { tone?: CalloutTone; children: React.ReactNode }) {
  const labels: Record<CalloutTone, string> = { tip: "Tip", warning: "Warning", info: "Note" };
  return (
    <div className={`docs-callout docs-callout-${tone}`}>
      <span className="docs-callout-label">{labels[tone]}</span>
      <div className="docs-callout-body">{children}</div>
    </div>
  );
}

type SlashCmd = { cmd: string; description: string; example?: string };

export function SlashCommandTable({ commands }: { commands: SlashCmd[] }) {
  const [active, setActive] = useState<number | null>(null);
  return (
    <div className="docs-slash-wrap">
      {commands.map((c, i) => (
        <div key={i}
          className={`docs-slash-row${active === i ? " open" : ""}`}
          onClick={() => setActive(active === i ? null : i)}
        >
          <div className="docs-slash-main">
            <code className="docs-code docs-slash-cmd">{c.cmd}</code>
            <span className="docs-slash-desc">{c.description}</span>
            {c.example && <span className="docs-slash-chevron">{active === i ? "▾" : "▸"}</span>}
          </div>
          {active === i && c.example && (
            <pre className="docs-slash-example">{c.example}</pre>
          )}
        </div>
      ))}
    </div>
  );
}

type Shortcut = { mac: string; win: string; action: string };
type ShortcutGroup = { label: string; shortcuts: Shortcut[] };

export function ShortcutPage({ groups }: { groups: ShortcutGroup[] }) {
  const [platform, setPlatform] = useState<"mac" | "win">("mac");
  return (
    <div className="docs-shortcuts-wrap">
      <div className="docs-shortcuts-platform-toggle">
        <button className={`docs-shortcuts-platform-btn${platform === "mac" ? " active" : ""}`}
          onClick={() => setPlatform("mac")}>macOS</button>
        <button className={`docs-shortcuts-platform-btn${platform === "win" ? " active" : ""}`}
          onClick={() => setPlatform("win")}>Windows / Linux</button>
      </div>
      {groups.map((group) => (
        <div key={group.label} className="docs-shortcut-group">
          <h3 className="docs-shortcut-group-label">{group.label}</h3>
          <div className="docs-shortcut-list">
            {group.shortcuts.map((s, i) => (
              <div key={i} className="docs-shortcut-row">
                <span className="docs-shortcut-action">{s.action}</span>
                <span className="docs-shortcut-keys">
                  {(platform === "mac" ? s.mac : s.win).split("+").map((k, j) => (
                    <React.Fragment key={j}>
                      {j > 0 && <span className="docs-shortcut-plus">+</span>}
                      <kbd className="docs-kbd">{k.trim()}</kbd>
                    </React.Fragment>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
