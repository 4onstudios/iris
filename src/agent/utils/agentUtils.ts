/**
 * Utility functions for agent improvements
 * Based on multi-agent-coding-system patterns
 */

type TruncationInfo = {
  originalLength: number;
  truncatedLength: number;
  savedChars: number;
  savedTokens: number;
  wasTruncated: boolean;
};

/**
 * Truncate environment response to prevent context window overflow
 * Keeps beginning and end of output for context
 *
 * @param {string} response - The response to truncate
 * @param {number} maxChars - Maximum characters (default: 12000, ~3k tokens)
 * @returns {string} Truncated response with notice
 */
export const truncateEnvironmentResponse = (
  response: string,
  maxChars = 12000
): string => {
  if (!response || typeof response !== "string") {
    return response;
  }

  if (response.length <= maxChars) {
    return response;
  }

  // Keep 80% from beginning, 20% from end
  const keepChars = Math.floor(maxChars * 0.8);
  const tailChars = maxChars - keepChars;
  const truncatedCount = response.length - maxChars;

  return `${response.slice(
    0,
    keepChars
  )}\n\n... [TRUNCATED ${truncatedCount} characters to prevent context overflow] ...\n\n${response.slice(
    -tailChars
  )}`;
};

/**
 * Check if response should be truncated
 * @param {string} response - The response to check
 * @param {number} threshold - Character threshold (default: 12000)
 * @returns {boolean}
 */
export const shouldTruncate = (response: string, threshold = 12000): boolean => {
  return (
    response && typeof response === "string" && response.length > threshold
  );
};

/**
 * Get truncation info for observability
 * @param {string} original - Original response
 * @param {string} truncated - Truncated response
 * @returns {object} Truncation metadata
 */
export const getTruncationInfo = (
  original: string,
  truncated: string
): TruncationInfo => {
  return {
    originalLength: original.length,
    truncatedLength: truncated.length,
    savedChars: original.length - truncated.length,
    savedTokens: Math.floor((original.length - truncated.length) / 4), // Rough estimate
    wasTruncated: original.length !== truncated.length,
  };
};
