import {
  budgetConversationHistoryByTokens,
  estimateTokensFromChars,
} from "../api/helpers/promptBudget";

describe("budgetConversationHistoryByTokens", () => {
  it("prepends a summary when older turns fall out of the window", () => {
    const history = [
      { role: "user", content: "older plan" },
      { role: "assistant", content: "older explanation" },
      { role: "user", content: "current bug" },
      { role: "assistant", content: "current fix" },
      { role: "user", content: "latest question" },
    ];

    const result = budgetConversationHistoryByTokens(history, 4, 128, 512);

    expect(result[0].role).toBe("system");
    expect(result[0].content).toContain("Conversation state:");
    expect(result[0].content).toContain("older plan");
    expect(result[0].content).not.toContain("\n-");
    expect(result.some((message) => message.content === "latest question")).toBe(true);
  });

  it("keeps a single short message unchanged", () => {
    const history = [{ role: "user", content: "short question" }];

    const result = budgetConversationHistoryByTokens(history, 4, 128, 512);

    expect(result).toHaveLength(1);
    expect(result[0].role).toBe("user");
    expect(result[0].content).toBe("short question");
  });

  it("does not exceed the total budget when only one message is being kept", () => {
    const history = [{ role: "user", content: "x".repeat(2000) }];

    const result = budgetConversationHistoryByTokens(history, 4, 128, 64);
    const totalTokenUsage = result.reduce(
      (total, message) => total + estimateTokensFromChars(message.content || "") + 10,
      0,
    );

    expect(result).toHaveLength(1);
    expect(totalTokenUsage).toBeLessThanOrEqual(64);
  });
});
