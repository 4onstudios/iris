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

    expect(markdown).toBe("~~~\nconst answer = 42;\n~~~");
  });

  it("does not break html code blocks that contain triple backticks", () => {
    const markdown = convertHtmlPasteToMarkdown(
      "<pre><code>Here is markdown: ```js\\nconsole.log(1);\\n```</code></pre>",
    );

    expect(markdown).toBe("~~~\nHere is markdown: ```js\\nconsole.log(1);\\n```\n~~~");
  });

  it("ignores non-content metadata and style tags in clipboard html", () => {
    const markdown = convertHtmlPasteToMarkdown(
      "<html><head><style>p{color:red}</style><title>Doc</title><meta charset='utf-8'></head><body><p>Hello</p></body></html>",
    );

    expect(markdown).toBe("Hello");
  });

  it("escapes markdown metacharacters in visible html text nodes", () => {
    const markdown = convertHtmlPasteToMarkdown(
      "<p>Use *literal* _text_ `code` [label]</p>",
    );

    expect(markdown).toBe("Use \\*literal\\* \\_text\\_ \\`code\\` \\[label\\]");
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
    ).toBe("~~~\nconst answer = 42;\nreturn answer;\n~~~");
  });

  it("uses a longer tilde fence when content contains triple tildes", () => {
    expect(
      convertPlainTextPasteToMarkdown("function demo() {\n  return \"~~~\";\n}"),
    ).toBe("~~~~\nfunction demo() {\n  return \"~~~\";\n}\n~~~~");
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