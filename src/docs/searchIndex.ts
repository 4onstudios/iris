/**
 * Starter building block for documentation search.
 *
 * This file does not render a search UI or choose a ranking strategy for you.
 * It gives a small, testable index and an intentionally simple baseline search
 * so you can understand the data flow before adding a dialog or fuzzy matcher.
 */
export type SearchDocument = {
  id: string;
  title: string;
  description: string;
  headings: string[];
};

export type SearchResult = SearchDocument & { score: number };

/** Normalize text so matching is case-insensitive and punctuation-tolerant. */
export function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Baseline ranking:
 * - exact title phrase: 100 points
 * - every query word in the title: 40 points
 * - every query word in a heading: 20 points
 * - every query word in the description: 10 points
 *
 * Replace this later with weighted token frequency, typo tolerance, or a
 * library such as MiniSearch—but keep the same input/output shape.
 */
export function searchDocs(query: string, documents: SearchDocument[]): SearchResult[] {
  const normalizedQuery = normalizeSearchText(query);
  const terms = normalizedQuery.split(" ").filter(Boolean);
  if (!terms.length) return [];

  return documents
    .map((document) => {
      const title = normalizeSearchText(document.title);
      const description = normalizeSearchText(document.description);
      const headings = document.headings.map(normalizeSearchText);
      const containsAll = (text: string) => terms.every((term) => text.includes(term));

      let score = 0;
      if (title.includes(normalizedQuery)) score += 100;
      if (containsAll(title)) score += 40;
      if (headings.some(containsAll)) score += 20;
      if (containsAll(description)) score += 10;
      return { ...document, score };
    })
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}
