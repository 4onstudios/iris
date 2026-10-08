import fs from "fs";
import path from "path";

describe("packaged startup diagnostics", () => {
  let listener: EventListener;

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"><div>Workspace</div></div>';
    const html = fs.readFileSync(path.resolve(__dirname, "../public/index.html"), "utf8");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    if (!script) throw new Error("Startup diagnostic script missing");
    const addListener = jest.spyOn(window, "addEventListener");
    window.eval(script);
    const registration = addListener.mock.calls.find(([type]) => type === "error");
    if (!registration) throw new Error("Startup error listener missing");
    listener = registration[1] as EventListener;
    addListener.mockRestore();
  });

  afterEach(() => {
    window.removeEventListener("error", listener);
    document.body.innerHTML = "";
  });

  const report = (message: string, stack: string) => {
    const error = new Error(message);
    error.stack = stack;
    window.dispatchEvent(new ErrorEvent("error", {
      error,
      message,
      filename: "tauri://localhost/bundle.js",
      lineno: 2,
      colno: 1804486,
    }));
  };

  it("preserves the message when WebKit provides a location-only stack", () => {
    report("Monaco worker failed", "@tauri://localhost/bundle.js:2:1804486");
    const diagnostic = document.getElementById("airis-error-diagnostic");
    expect(diagnostic?.textContent).toContain("AIRIS failed to start.");
    expect(diagnostic?.textContent).toContain("Monaco worker failed");
    expect(diagnostic?.textContent).toContain("@tauri://localhost/bundle.js:2:1804486");
    expect(document.getElementById("root")?.textContent).toBe("Workspace");
  });

  it("keeps a mounted workspace intact and offers dismissible runtime diagnostics", () => {
    const root = document.getElementById("root")!;
    root.setAttribute("data-airis-mounted", "true");
    const workspace = root.firstChild;
    report("Editor error", "Error: Editor error\n@bundle.js:2:1");
    expect(root.firstChild).toBe(workspace);
    expect(document.getElementById("airis-error-diagnostic")?.textContent)
      .toContain("AIRIS encountered a runtime error.");
    document.querySelector<HTMLButtonElement>("#airis-error-diagnostic button")!.click();
    expect(document.getElementById("airis-error-diagnostic")).toBeNull();
    expect(root.firstChild).toBe(workspace);
  });

  it("shows errors without a stack and renders untrusted messages as text", () => {
    window.dispatchEvent(new ErrorEvent("error", { message: "<img src=x onerror=alert(1)>" }));
    expect(document.getElementById("airis-error-diagnostic")?.textContent)
      .toContain("<img src=x onerror=alert(1)>");
    expect(document.querySelector("#airis-error-diagnostic img")).toBeNull();
  });

  it("updates one diagnostic panel for repeated errors without duplicating the message", () => {
    report("First error", "");
    report("Second error", "Error: Second error\n@bundle.js:2:1");
    expect(document.querySelectorAll("#airis-error-diagnostic")).toHaveLength(1);
    const text = document.getElementById("airis-error-diagnostic")!.textContent!;
    expect(text).not.toContain("First error");
    expect(text.match(/Second error/g)).toHaveLength(1);
  });
});
