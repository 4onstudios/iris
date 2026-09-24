import React from "react";

type ShortcutPlatform = "mac" | "win";

const SHORTCUT_GROUPS = [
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

type ShortcutsSectionProps = {
  platform: ShortcutPlatform;
  onPlatformChange: (platform: ShortcutPlatform) => void;
};

export default function ShortcutsSection({ platform, onPlatformChange }: ShortcutsSectionProps) {
  return (
    <section id="shortcuts" className="shortcuts-section reveal-on-scroll" aria-labelledby="shortcuts-title">
      <div className="shortcuts-heading">
        <div>
          <p className="section-label shortcuts-label">AIRIS Shortcuts</p>
          <h2 id="shortcuts-title" className="shortcuts-title">Stay in the flow.</h2>
          <p className="shortcuts-subtitle">Everyday AIRIS actions are ready at your fingertips, so your hands can stay on the keyboard.</p>
        </div>
        <div className="shortcuts-platform-toggle" role="group" aria-label="Shortcut platform">
          <button
            className={platform === "mac" ? "active" : ""}
            onClick={() => onPlatformChange("mac")}
            aria-pressed={platform === "mac"}
          >macOS</button>
          <button
            className={platform === "win" ? "active" : ""}
            onClick={() => onPlatformChange("win")}
            aria-pressed={platform === "win"}
          >Windows / Linux</button>
        </div>
      </div>
      <div className="shortcuts-grid">
        {SHORTCUT_GROUPS.map((group) => (
          <div className="landing-shortcut-group" key={group.label}>
            <h3>{group.label}</h3>
            <div className="landing-shortcut-list">
              {group.shortcuts.map((shortcut) => (
                <div className="landing-shortcut-row" key={shortcut.action}>
                  <span>{shortcut.action}</span>
                  <ShortcutKeys value={shortcut[platform]} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <a className="shortcuts-reference-link" href="/docs/keyboard-shortcuts">View the complete shortcut reference <span aria-hidden="true">→</span></a>
    </section>
  );
}
