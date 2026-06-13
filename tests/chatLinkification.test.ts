import {
  linkifyAssistantMarkdown,
  parseWorkspaceFileLinkHref,
} from "../src/containers/utils/chatLinkification";

describe("chat linkification", () => {
  it("linkifies plain file paths", () => {
    const input = "See src/containers/ChatBot.tsx for details.";
    const output = linkifyAssistantMarkdown(input);

    expect(output).toContain(
      "[src/containers/ChatBot.tsx](src/containers/ChatBot.tsx)",
    );
  });

  it("linkifies file paths with line numbers", () => {
    const input = "Update src/containers/ChatBot.tsx:3423 next.";
    const output = linkifyAssistantMarkdown(input);

    expect(output).toContain(
      "[src/containers/ChatBot.tsx:3423](src/containers/ChatBot.tsx#L3423)",
    );
  });

  it("does not modify fenced code blocks", () => {
    const input = "```ts\\nconst p = 'src/containers/ChatBot.tsx:3423';\\n```";
    const output = linkifyAssistantMarkdown(input);

    expect(output).toBe(input);
  });

  it("does not double-link existing markdown links", () => {
    const input = "Use [ChatBot](src/containers/ChatBot.tsx#L3423).";
    const output = linkifyAssistantMarkdown(input);

    expect(output).toBe(input);
  });

  it("linkifies symbol in file references", () => {
    const input = "Inspect handleFileClick in src/containers/ChatBot.tsx:3423.";
    const output = linkifyAssistantMarkdown(input);

    expect(output).toContain(
      "[handleFileClick in src/containers/ChatBot.tsx:3423](src/containers/ChatBot.tsx#L3423)",
    );
  });

  it("parses workspace file href and line", () => {
    expect(parseWorkspaceFileLinkHref("src/containers/ChatBot.tsx#L3423")).toEqual({
      path: "src/containers/ChatBot.tsx",
      line: 3423,
    });
  });

  it("ignores external href", () => {
    expect(parseWorkspaceFileLinkHref("https://example.com")).toBeNull();
  });

  it("parses encoded href and strips leading dot slash", () => {
    expect(
      parseWorkspaceFileLinkHref("./src/containers/ChatMessage.tsx%23L100"),
    ).toEqual({
      path: "src/containers/ChatMessage.tsx",
      line: 100,
    });
  });
});
