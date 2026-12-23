import type { UzslAnnotatedSegment } from './uzslLandmarkDataset';

export type CollectionGroup = 'all' | 'baseline' | 'added' | 'control';
export type CollectionItem = { id: string; gloss: string; group: Exclude<CollectionGroup, 'all'> };

// Only caller-confirmed drafts are counted. An utterance may contain multiple signs.
export function addRepetitions(
  saved: ReadonlyMap<string, number>,
  recordings: readonly { segments: readonly UzslAnnotatedSegment[] }[]
) {
  const totals = new Map(saved);
  for (const {segments} of recordings) {
    for (const segment of segments) {
      if (segment.kind !== 'sign') continue;
      totals.set(segment.gloss, (totals.get(segment.gloss) ?? 0) + 1);
    }
  }
  return totals;
}

export function collectionPlan(
  items: readonly CollectionItem[],
  group: CollectionGroup,
  totals: ReadonlyMap<string, number>,
  goal: number,
  current: string,
) {
  if (!Number.isSafeInteger(goal) || goal < 1) throw new Error('Choose a positive repetition goal');
  const choices = items.filter(item => group === 'all' || item.group === group);
  const start = choices.findIndex(item => item.id === current) + 1;
  let next: CollectionItem | null = null;
  let lowest = goal;
  let complete = 0;
  let remaining = 0;
  // Prefer the fewest examples. Rotate equal counts in the manifest order.
  for (let i = 0; i < choices.length; i++) {
    const item = choices[(start + i) % choices.length];
    const count = totals.get(item.id) ?? 0;
    if (count >= goal) complete++;
    else remaining += goal - count;
    if (count < lowest) {
      next = item;
      lowest = count;
    }
  }
  return { next, complete, remaining, size: choices.length };
}

export type ExportReceipt = {
  bytes: number;
  digest: Promise<ArrayBuffer | null>;
};

async function digest(blob: Blob): Promise<ArrayBuffer | null> {
  try {
    return await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  } catch {
    return null;
  }
}

// Bind to the exact downloaded bytes, including timestamps, purpose and boundaries.
// The receipt stores no landmarks. A click on a download link is not proof of a saved file.
export function exportReceipt(blob: Blob): ExportReceipt {
  return { bytes: blob.size, digest: digest(blob) };
}

export async function checkExport(receipt: ExportReceipt, file: Blob): Promise<'match' | 'different' | 'unavailable'> {
  if (file.size !== receipt.bytes) return 'different';
  const expected = await receipt.digest;
  if (!expected) return 'unavailable';
  const actual = await digest(file);
  if (!actual) return 'unavailable';
  const bytes = new Uint8Array(actual);
  return new Uint8Array(expected).every((byte, i) => byte === bytes[i]) ? 'match' : 'different';
}
