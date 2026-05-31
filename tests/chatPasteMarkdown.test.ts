import {
  convertClipboardPasteToMarkdown,
  convertHtmlPasteToMarkdown,
  convertPlainTextPasteToMarkdown,
} from "../src/containers/utils/pasteMarkdown";

describe("convertHtmlPasteToMarkdown", () => {
  it("preserves basic inline markdown semantics", () => {
    const markdown = convertHtmlPasteToMarkdown(
      "<p>Hello <strong>world</strong> and <a href='https://example.com'>link</a>.</p>",
    );

    expect(markdown).toBe("Hello **world** and [link](https://example.com).");
  });

  it("converts lists into markdown bullets", () => {
    const markdown = convertHtmlPasteToMarkdown(
      "<ul><li>First item</li><li>Second item</li></ul>",
    );

    expect(markdown).toBe("- First item\n- Second item");
  });

  it("converts preformatted text into fenced code blocks", () => {
    const markdown = convertHtmlPasteToMarkdown(
      "<pre><code>const answer = 42;</code></pre>",
    );

    expect(markdown).toBe("```\nconst answer = 42;\n```");
  });

  it("returns null for empty html", () => {
    expect(convertHtmlPasteToMarkdown("   ")).toBeNull();
  });

  it("keeps plain prose as plain text", () => {
    expect(convertPlainTextPasteToMarkdown("Hello world")).toBe("Hello world");
  });

  it("wraps multi-line code-like text in a fenced block", () => {
    expect(
      convertPlainTextPasteToMarkdown("const answer = 42;\nreturn answer;"),
    ).toBe("```\nconst answer = 42;\nreturn answer;\n```");
  });

  it("passes markdown-like lists through unchanged", () => {
    expect(convertPlainTextPasteToMarkdown("- first\n- second")).toBe("- first\n- second");
  });

  it("prefers html conversion when both html and plain text are available", () => {
    expect(
      convertClipboardPasteToMarkdown(
        "<p><strong>Bold</strong></p>",
        "plain text fallback",
      ),
    ).toBe("**Bold**");
  });
});