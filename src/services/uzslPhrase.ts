// A phrase is explicit user-selected text, never a transcript or a model claim.
export const PHRASE_LIMIT = 500;
export function appendUzslWord(phrase: string, suggestion: string): string | null {
  const word = suggestion.trim();
  if (!word || /[\u0000-\u001F\u007F]/u.test(word)) return null;
  const text = [phrase.trim(), word].filter(Boolean).join(' ');
  return text.length <= PHRASE_LIMIT ? text : null;
}
