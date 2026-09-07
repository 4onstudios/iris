/**
 * @jest-environment node
 *
 * Browser-level coverage for the compact (stacked) layout at the 600px desktop
 * minimum window size introduced by the full-screen chat work.
 *
 * The jsdom App/ChatBot tests deliberately mock `App.css`/`ResizablePanel.css`
 * (see `moduleNameMapper` in jest.config.cjs) and stub out `ResizablePanel`, so
 * they cannot catch a regression that clips or hides a panel at narrow widths.
 * This suite closes that gap by rendering the *real* `ResizablePanel` component
 * and loading the *real* stylesheets in headless Chrome at a 600x680 viewport —
 * matching `src-tauri/src/window_size.rs` (MIN_WIDTH 600 / MIN_HEIGHT 680).
 *
 * Anything asserted here is measured from actual layout boxes, not from class
 * names, so a CSS change that breaks the stacked layout fails the test.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { pathToFileURL } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Browser, Page } from "puppeteer";
import puppeteer from "puppeteer";
import ResizablePanel from "../src/components/ResizablePanel";

// Keep in sync with src-tauri/src/window_size.rs
const MIN_WIDTH = 600;
const MIN_HEIGHT = 680;

// Real chrome heights: .header-desktop (Header.css) and .app-footer-bar (App.css)
const HEADER_HEIGHT = 38;
const FOOTER_HEIGHT = 24;

const STYLES_DIR = path.resolve(__dirname, "../src/styles");

type LayoutOptions = {
  sidebarVisible?: boolean;
  sidebarExpanded?: boolean;
  chatFullscreen?: boolean;
  terminalOpen?: boolean;
  terminalHeight?: number;
  /**
   * Restored panel widths. `ResizablePanel` seeds its width state from
   * localStorage (`panel-width-<storageKey>`) and falls back to `defaultWidth`,
   * so injecting the restored value as `defaultWidth` exercises the exact same
   * initial render a saved width produces — without depending on localStorage,
   * which Chrome denies on `file://` origins.
   */
  sidebarWidth?: number;
  chatWidth?: number;
};

/**
 * Mirrors the layout-relevant markup of `src/routes/App.tsx` (the `.body` /
 * `.main-content` subtree). The panels are rendered with the real
 * `ResizablePanel` component so their class names (including `collapsed`) and
 * inline widths come from production code rather than being hand-copied.
 */
const renderMainContent = ({
  sidebarVisible = true,
  sidebarExpanded = true,
  chatFullscreen = false,
  terminalOpen = false,
  terminalHeight = 250,
  sidebarWidth = 300,
  chatWidth = 400,
}: LayoutOptions): string => {
  // Kept mounted while chat is fullscreen and hidden instead, so the sidebar's
  // local state survives the toggle (mirrors App.tsx).
  const showSidebar = sidebarVisible;
  const hideSidebar = sidebarVisible && chatFullscreen;

  return renderToStaticMarkup(
    <div className="body">
      <div className={`main-content ${terminalOpen ? "with-terminal" : ""}`}>
        {showSidebar && (
          <div
            id="sidebar-activity-bar-host"
            className="sidebar-activity-bar-host"
            style={{ display: hideSidebar ? "none" : undefined }}
          >
            {renderActivityBar()}
          </div>
        )}

        {showSidebar && (
          <ResizablePanel
            defaultWidth={sidebarWidth}
            minWidth={48}
            maxWidth={600}
            side="left"
            storageKey={null}
            forceWidth={sidebarExpanded ? null : 0}
            snapThreshold={120}
            hideResizeHandle={hideSidebar}
            style={{ display: hideSidebar ? "none" : undefined, order: 0 }}
          >
            <div data-testid="sidebar-body" className="sidebar-probe">
              sidebar
            </div>
          </ResizablePanel>
        )}

        <div
          className={`editor-column${terminalOpen ? " has-terminal" : ""}`}
          style={{
            display: chatFullscreen ? "none" : undefined,
            order: 1,
          }}
        >
          <div className="editor-container">
            <div data-testid="editor-body" className="editor-probe">
              editor
            </div>
          </div>

          <div
            className="terminal-container"
            style={{
              height: terminalOpen ? `${terminalHeight}px` : 0,
              overflow: terminalOpen ? undefined : "hidden",
              display: terminalOpen ? undefined : "none",
            }}
          >
            <div data-testid="terminal-body">terminal</div>
          </div>
        </div>

        <ResizablePanel
          defaultWidth={chatWidth}
          minWidth={300}
          maxWidth={800}
          side="right"
          storageKey={null}
          hideResizeHandle={chatFullscreen}
          className={chatFullscreen ? "chatbot-fullscreen-panel" : undefined}
          style={
            chatFullscreen
              ? { flex: "1 1 auto", width: "100%", minWidth: 0, order: 0 }
              : { order: 2 }
          }
        >
          <div data-testid="chat-body" className="chat-probe">
            chat
          </div>
        </ResizablePanel>
      </div>

      <div className="app-footer-bar">
        <div className="footer-section">footer</div>
      </div>
    </div>,
  );
};

/**
 * Mirrors the activity bar `SideBar` portals into
 * `#sidebar-activity-bar-host` (see the `activityBar` element in
 * `src/containers/SideBar.tsx`).
 *
 * The shape matters as much as the class names: each control is a
 * `button.icon-button` (12px padding) wrapping a 20px `svg.icon-lg`, so the
 * strip is ~44px tall. A placeholder `div` carrying an invented class would
 * collapse to just the host's 1px border and hand these vertical-fit
 * assertions ~40px of space the real App never has, hiding exactly the
 * clipping this suite exists to catch. All five production tabs are rendered
 * because the compact layout lays them out in a row.
 */
const SIDEBAR_TAB_COUNT = 5;

const renderActivityBar = () => (
  <div
    className="sidebar-icons"
    role="navigation"
    aria-label="Sidebar sections"
  >
    {Array.from({ length: SIDEBAR_TAB_COUNT }, (_, index) => (
      <button
        key={index}
        type="button"
        className={`icon-button ${index === 0 ? "active" : ""}`}
        data-testid="activity-icon"
      >
        <svg className="icon-lg" viewBox="0 0 24 24" aria-hidden="true" />
      </button>
    ))}
  </div>
);

const buildHtml = (options: LayoutOptions): string => {
  // Link the real stylesheets so their own `@import` rules resolve on disk.
  // Order matches production: component stylesheets (ResizablePanel.css,
  // SideBar.css) before App.css (imported by App.tsx), which is what makes
  // App.css win equal-specificity ties — including the compact overrides that
  // turn the activity bar into a horizontal strip.
  //
  // `pathToFileURL` rather than the raw path: on Windows a bare
  // `C:\repo\src\styles\App.css` href parses as a `c:` URL, not a `file:` one,
  // so the stylesheets would silently fail to load and every measurement here
  // would be taken against unstyled markup.
  const link = (file: string) =>
    `<link rel="stylesheet" href="${pathToFileURL(
      path.join(STYLES_DIR, file),
    ).href}">`;

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    ${link("theme.css")}
    ${link("ResizablePanel.css")}
    ${link("SideBar.css")}
    ${link("App.css")}
    <style>
      /* Minimal app shell: only the chrome the layout has to fit around.
         The .app wrapper is production markup - the ".app .body" rules and
         ".app { overflow: hidden }" both depend on it. */
      html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }
      .app-probe-header { height: ${HEADER_HEIGHT}px; flex-shrink: 0; }
      /* Make probes measurable without affecting layout. */
      .sidebar-probe, .editor-probe, .chat-probe { width: 100%; height: 100%; }
    </style>
  </head>
  <body>
    <div class="app">
      <div class="app-probe-header"></div>
      ${renderMainContent(options)}
    </div>
  </body>
</html>`;
};

type Box = {
  present: boolean;
  visible: boolean;
  width: number;
  height: number;
  top: number;
  bottom: number;
};

type Measurements = {
  viewport: { width: number; height: number };
  activityBar: Box;
  sidebarPanel: Box;
  editorColumn: Box;
  editorContainer: Box;
  terminal: Box;
  chatPanel: Box;
  mainContent: Box;
  overflowsHorizontally: boolean;
  overflowsVertically: boolean;
  editorColumnOverflows: boolean;
};

let browser: Browser;
let page: Page;
let tmpDir: string;
let htmlIndex = 0;

const measure = async (options: LayoutOptions): Promise<Measurements> => {
  // Each variant gets its own file so Chrome never serves a cached layout.
  const file = path.join(tmpDir, `layout-${htmlIndex++}.html`);
  fs.writeFileSync(file, buildHtml(options));
  await page.goto(pathToFileURL(file).href, { waitUntil: "load" });

  return page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (!el) {
        return {
          present: false,
          visible: false,
          width: 0,
          height: 0,
          top: 0,
          bottom: 0,
        };
      }
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const onScreen =
        rect.width > 0 &&
        rect.height > 0 &&
        rect.top < window.innerHeight &&
        rect.bottom > 0 &&
        rect.left < window.innerWidth &&
        rect.right > 0;
      return {
        present: true,
        visible:
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          onScreen,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
      };
    };

    const main = document.querySelector(".main-content") as HTMLElement;

    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      activityBar: box(".sidebar-activity-bar-host"),
      // The sidebar is the panel that actually contains the sidebar probe.
      sidebarPanel: box(".resizable-panel:has(.sidebar-probe)"),
      editorColumn: box(".editor-column"),
      editorContainer: box(".editor-container"),
      terminal: box(".terminal-container"),
      chatPanel: box(".resizable-panel:has(.chat-probe)"),
      mainContent: box(".main-content"),
      overflowsHorizontally:
        document.documentElement.scrollWidth > window.innerWidth,
      overflowsVertically: main
        ? main.scrollHeight > main.clientHeight + 1
        : false,
      editorColumnOverflows: (() => {
        const col = document.querySelector(
          ".editor-column",
        ) as HTMLElement | null;
        return col ? col.scrollHeight > col.clientHeight + 1 : false;
      })(),
    };
  });
};

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "iris-compact-layout-"));
  try {
    browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
  } catch (error) {
    throw new Error(
      "Could not launch headless Chrome for the compact-layout test. " +
        "Puppeteer downloads it via its postinstall step, so run `npm ci` " +
        "(or `npx puppeteer browsers install chrome`) and retry.\n" +
        `Original error: ${(error as Error).message}`,
    );
  }
  page = await browser.newPage();
  await page.setViewport({ width: MIN_WIDTH, height: MIN_HEIGHT });
}, 120000);

afterAll(async () => {
  if (browser) await browser.close();
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

/**
 * The harness above re-implements App's layout subtree so it can be measured
 * without booting the whole application. That creates a drift risk: if App.tsx
 * renames a layout class, the harness would keep testing a structure that no
 * longer ships. This guard fails loudly when the two diverge.
 */
describe("harness fidelity", () => {
  it("uses the same layout class names as the components it stands in for", () => {
    const read = (rel: string) =>
      fs.readFileSync(path.resolve(__dirname, rel), "utf8");

    const appSource = read("../src/routes/App.tsx");
    const footerSource = read("../src/components/StatusFooter.tsx");
    const sidebarSource = read("../src/containers/SideBar.tsx");

    for (const token of [
      "main-content",
      "sidebar-activity-bar-host",
      "editor-column",
      "has-terminal",
      "editor-container",
      "terminal-container",
      "chatbot-fullscreen-panel",
    ]) {
      expect(appSource).toContain(token);
    }

    // The activity bar stands in for the subtree SideBar portals into the
    // host, so its controls must keep production's shape. A placeholder with
    // an invented class would silently measure as ~1px and inflate the
    // vertical budget these tests check.
    for (const token of ["sidebar-icons", "icon-button", "icon-lg"]) {
      expect(sidebarSource).toContain(token);
    }

    expect(footerSource).toContain("app-footer-bar");
  });
});

describe(`compact layout at ${MIN_WIDTH}x${MIN_HEIGHT} (minimum desktop window)`, () => {
  it("stacks the layout so sidebar, editor and chat are all reachable", async () => {
    const m = await measure({});

    expect(m.viewport).toEqual({ width: MIN_WIDTH, height: MIN_HEIGHT });

    // Every region must be on screen with real height — this is the core
    // guarantee the ≤700px stacked layout exists to provide.
    expect(m.sidebarPanel.visible).toBe(true);
    expect(m.editorColumn.visible).toBe(true);
    expect(m.chatPanel.visible).toBe(true);
    expect(m.activityBar.visible).toBe(true);

    for (const region of [m.sidebarPanel, m.editorColumn, m.chatPanel]) {
      expect(region.height).toBeGreaterThan(40);
      // Stacked layout: each region spans the full window width.
      expect(region.width).toBe(MIN_WIDTH);
    }

    // Regions are stacked vertically, not overlapping side by side.
    expect(m.sidebarPanel.top).toBeGreaterThanOrEqual(m.activityBar.bottom);
    expect(m.editorColumn.top).toBeGreaterThanOrEqual(m.sidebarPanel.bottom);
    expect(m.chatPanel.top).toBeGreaterThanOrEqual(m.editorColumn.bottom);

    // Nothing is clipped by `.main-content { overflow: hidden }`.
    expect(m.chatPanel.bottom).toBeLessThanOrEqual(MIN_HEIGHT - FOOTER_HEIGHT);
    expect(m.overflowsVertically).toBe(false);
    expect(m.overflowsHorizontally).toBe(false);
  }, 60000);

  it("releases the collapsed sidebar's vertical space to the other regions", async () => {
    const expanded = await measure({ sidebarExpanded: true });
    const collapsed = await measure({ sidebarExpanded: false });

    // Collapsing must actually surrender the row, not leave an empty panel.
    expect(expanded.sidebarPanel.height).toBeGreaterThan(40);
    expect(collapsed.sidebarPanel.height).toBe(0);

    // The reclaimed space goes to the editor rather than vanishing.
    expect(collapsed.editorColumn.height).toBeGreaterThan(
      expanded.editorColumn.height,
    );
    expect(collapsed.chatPanel.visible).toBe(true);
    expect(collapsed.editorColumn.visible).toBe(true);
    expect(collapsed.overflowsVertically).toBe(false);
  }, 60000);

  it("keeps the editor usable when the terminal is open, at any saved height", async () => {
    const closed = await measure({ terminalOpen: false });
    expect(closed.terminal.visible).toBe(false);

    // 250 is the default; 600 is the maximum a saved window state can restore.
    for (const terminalHeight of [250, 300, 450, 600]) {
      const open = await measure({ terminalOpen: true, terminalHeight });

      expect(open.terminal.visible).toBe(true);
      // The terminal must never squeeze the primary editor out of existence.
      expect(open.editorContainer.height).toBeGreaterThanOrEqual(140);
      expect(open.editorColumn.height).toBeGreaterThanOrEqual(240);
      expect(open.overflowsVertically).toBe(false);

      // The editor and terminal must actually *fit* inside the column. Without
      // a shrink/cap on the terminal, a large saved height (300-600px) makes
      // their combined height exceed the column and `overflow: hidden` clips
      // whichever one loses — the editor's reserved height alone is not enough.
      expect(open.editorColumnOverflows).toBe(false);
      expect(open.editorContainer.height + open.terminal.height).toBeLessThanOrEqual(
        open.editorColumn.height,
      );

      // Sibling regions stay reachable with the terminal open.
      expect(open.sidebarPanel.visible).toBe(true);
      expect(open.chatPanel.visible).toBe(true);
    }
  }, 90000);

  it("hides the sidebar and editor in fullscreen chat, and restores them after", async () => {
    const before = await measure({ chatFullscreen: false });
    const fullscreen = await measure({ chatFullscreen: true });
    const after = await measure({ chatFullscreen: false });

    // Fullscreen: sidebar and activity bar stay mounted (preserving their
    // state) but are hidden, as is the editor column.
    expect(fullscreen.sidebarPanel.present).toBe(true);
    expect(fullscreen.sidebarPanel.visible).toBe(false);
    expect(fullscreen.activityBar.present).toBe(true);
    expect(fullscreen.activityBar.visible).toBe(false);
    expect(fullscreen.editorColumn.visible).toBe(false);

    // Chat takes the whole content area rather than a stacked slice.
    expect(fullscreen.chatPanel.visible).toBe(true);
    expect(fullscreen.chatPanel.width).toBe(MIN_WIDTH);
    expect(fullscreen.chatPanel.height).toBeGreaterThan(before.chatPanel.height);
    expect(fullscreen.chatPanel.height).toBe(fullscreen.mainContent.height);
    expect(fullscreen.overflowsVertically).toBe(false);

    // Round trip restores the stacked layout exactly.
    expect(after.sidebarPanel.visible).toBe(true);
    expect(after.editorColumn.visible).toBe(true);
    expect(after.chatPanel.visible).toBe(true);
    expect(after.sidebarPanel.height).toBe(before.sidebarPanel.height);
    expect(after.editorColumn.height).toBe(before.editorColumn.height);
    expect(after.chatPanel.height).toBe(before.chatPanel.height);
  }, 90000);

  it("keeps the stacked compact layout active just above the original 700px cutoff", async () => {
    await page.setViewport({ width: 800, height: 680 });
    try {
      const compact = await measure({});

      expect(compact.sidebarPanel.visible).toBe(true);
      expect(compact.editorColumn.visible).toBe(true);
      expect(compact.chatPanel.visible).toBe(true);
      expect(compact.sidebarPanel.width).toBe(800);
      expect(compact.editorColumn.top).toBeGreaterThanOrEqual(
        compact.sidebarPanel.bottom,
      );
      expect(compact.chatPanel.top).toBeGreaterThanOrEqual(
        compact.editorColumn.bottom,
      );
      expect(compact.overflowsVertically).toBe(false);
    } finally {
      await page.setViewport({ width: MIN_WIDTH, height: MIN_HEIGHT });
    }
  }, 60000);

  it("stacks cleanly at maximum saved panel widths in a compact window", async () => {
    await page.setViewport({ width: 800, height: 680 });
    try {
      const compact = await measure({ sidebarWidth: 600, chatWidth: 800 });

      // Restored widths must not survive into the stacked layout.
      expect(compact.sidebarPanel.width).toBe(800);
      expect(compact.chatPanel.width).toBe(800);
      expect(compact.editorColumn.visible).toBe(true);
      expect(compact.overflowsHorizontally).toBe(false);
      expect(compact.overflowsVertically).toBe(false);
    } finally {
      await page.setViewport({ width: MIN_WIDTH, height: MIN_HEIGHT });
    }
  }, 60000);

  it("does not leak the stacked layout into wide windows", async () => {
    await page.setViewport({ width: 1400, height: 900 });
    try {
      const wide = await measure({});

      // Above the breakpoint the panels sit side by side at their own widths.
      expect(wide.sidebarPanel.width).toBe(300);
      expect(wide.chatPanel.width).toBe(400);
      expect(wide.sidebarPanel.width).toBeLessThan(1400);

      // Side-by-side means they share the same vertical band.
      expect(wide.sidebarPanel.top).toBe(wide.chatPanel.top);
      expect(wide.editorColumn.top).toBe(wide.sidebarPanel.top);
      expect(wide.overflowsHorizontally).toBe(false);
    } finally {
      await page.setViewport({ width: MIN_WIDTH, height: MIN_HEIGHT });
    }
  }, 60000);

  it("keeps the editor usable at maximum saved panel widths in a wide window", async () => {
    // Worst case above the compact breakpoint: a sidebar restored at its 600px
    // maximum plus a chat restored at its 800px maximum plus the 48px activity
    // bar needs 1448px — more than this 1400px window has.
    await page.setViewport({ width: 1400, height: 900 });
    try {
      const wide = await measure({ sidebarWidth: 600, chatWidth: 800 });

      // The panels are side by side (not stacked), so this is the wide layout.
      expect(wide.sidebarPanel.top).toBe(wide.chatPanel.top);
      expect(wide.editorColumn.top).toBe(wide.sidebarPanel.top);

      // The editor must survive with usable width rather than collapsing.
      expect(wide.editorColumn.width).toBeGreaterThanOrEqual(300);
      expect(wide.editorContainer.visible).toBe(true);
      expect(wide.editorContainer.width).toBeGreaterThanOrEqual(300);

      // The panels give up the overflow instead, while staying above their own
      // configured minimums (sidebar 48, chat 300).
      expect(wide.sidebarPanel.width).toBeLessThan(600);
      expect(wide.chatPanel.width).toBeLessThan(800);
      expect(wide.sidebarPanel.width).toBeGreaterThanOrEqual(48);
      expect(wide.chatPanel.width).toBeGreaterThanOrEqual(300);

      // Everything still fits: no clipping, no horizontal scroll.
      expect(
        wide.activityBar.width + wide.sidebarPanel.width +
          wide.editorColumn.width + wide.chatPanel.width,
      ).toBeLessThanOrEqual(1400);
      expect(wide.overflowsHorizontally).toBe(false);
    } finally {
      await page.setViewport({ width: MIN_WIDTH, height: MIN_HEIGHT });
    }
  }, 60000);
});
