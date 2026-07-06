/**
 * Escape a string so it can be safely embedded as a literal inside a
 * `RegExp`. Escapes every character with special meaning in a JavaScript
 * regular expression (`. * + ? ^ $ { } ( ) | [ ] \\`).
 *
 * @example
 *   new RegExp(escapeRegExp("a.b(c)")) // matches the literal text "a.b(c)"
 */
export const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
