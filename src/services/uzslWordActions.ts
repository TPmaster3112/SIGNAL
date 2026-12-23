// Preserve letters such as O‘ and G‘. Search approximations cannot identify a class.
export function spellingKey(value: string): string {
  return value.normalize('NFC').toLowerCase().replace(/[‘’ʻʼ`]/gu, "'").replace(/[_\s]+/gu, ' ').trim();
}

export function uniqueLabelIndex(labels: readonly string[]) {
  const index = new Map<string, number | null>();
  labels.forEach((label, id) => {
    const key = spellingKey(label);
    if (key) index.set(key, index.has(key) ? null : id);
  });
  return index;
}

export function wordTargets(
  word: {id: string; latin: string; recognitionStatus: string},
  baseline: readonly string[],
  research: ReadonlyMap<string, number | null>
) {
  return {
    baseline: word.recognitionStatus === 'trained' && baseline.includes(word.id) ? word.id : null,
    research: word.recognitionStatus === 'alphabet' ? null : research.get(spellingKey(word.latin)) ?? null,
  };
}

export function researchTarget(value: string | null, count: number): number | null {
  if (!value || !/^(0|[1-9]\d{0,3})$/.test(value)) return null;
  const id = Number(value);
  return id < count ? id : null;
}

function validText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && !!value.trim() && !/\p{Cc}/u.test(value);
}

// Navigation may supply editable text only. Never accept samples, ids or review status.
export function dictionaryDraft(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2 ||
      !('latin' in value) || !('uzbek' in value) || !validText(value.latin, 50) || !validText(value.uzbek, 100)) return null;
  return {label: value.latin.trim(), meaning: value.uzbek.trim(), languageCode: 'uzsl', category: 'general'};
}
