export type BackupPoint =
  { x: number; y: number; z: number } | [number, number, number, ...number[]];

export interface BackupSample {
  id: string;
  signId: string;
  timestamp: number;
  duration: number;
  landmarks: BackupPoint[][];
}

export interface BackupSign {
  id: string;
  label: string;
  meaning: string;
  category: string;
  languageCode?: string;
  createdAt: number;
  updatedAt: number;
  sampleCount?: number;
  samples: BackupSample[];
}

export interface SignalBackup {
  signs?: BackupSign[];
  settings?: Record<string, unknown>;
  quickPhrases?: string | null;
  exportedAt?: string;
  version?: string;
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPoint(value: unknown): value is BackupPoint {
  if (Array.isArray(value)) return value.length >= 3 && value.slice(0, 3).every(Number.isFinite);
  return isRecord(value) && [value.x, value.y, value.z].every(Number.isFinite);
}

export function isValidBackupPayload(value: unknown): value is SignalBackup {
  if (!isRecord(value)) return false;
  if (value.signs === undefined && value.settings === undefined && value.quickPhrases === undefined) return false;
  if (value.signs !== undefined && !Array.isArray(value.signs)) return false;
  if (value.settings !== undefined && !isRecord(value.settings)) return false;
  if (
    value.quickPhrases !== undefined &&
    value.quickPhrases !== null &&
    typeof value.quickPhrases !== 'string'
  )
    return false;

  if (value.quickPhrases) {
    try {
      const phrases = JSON.parse(value.quickPhrases);
      if (!isRecord(phrases)) return false;
      for (const category of Object.values(phrases)) {
        if (!isRecord(category)) return false;
        if (
          category.phrases !== undefined &&
          (!Array.isArray(category.phrases) ||
            !category.phrases.every(
              (phrase: any) =>
                isRecord(phrase) && typeof phrase.id === 'string' && typeof phrase.text === 'string'
            ))
        )
          return false;
      }
    } catch {
      return false;
    }
  }

  const signIds = new Set<string>();
  const sampleIds = new Set<string>();
  const acceptId = (ids: Set<string>, id: unknown) => {
    if (typeof id !== 'string' || !id.trim() || ids.has(id)) return false;
    ids.add(id);
    return true;
  };
  return (value.signs || []).every(
    (sign: any) =>
      isRecord(sign) &&
      acceptId(signIds, sign.id) &&
      (sign.languageCode === undefined || typeof sign.languageCode === 'string') &&
      typeof sign.label === 'string' &&
      sign.label.length <= 100 &&
      typeof sign.meaning === 'string' &&
      sign.meaning.length <= 500 &&
      typeof sign.category === 'string' &&
      Number.isFinite(sign.createdAt) &&
      Number.isFinite(sign.updatedAt) &&
      Array.isArray(sign.samples) &&
      sign.samples.every(
        (sample: any) =>
          isRecord(sample) &&
          acceptId(sampleIds, sample.id) &&
          sample.signId === sign.id &&
          Number.isFinite(sample.timestamp) &&
          Number.isFinite(sample.duration) &&
          Array.isArray(sample.landmarks) &&
          sample.landmarks.length >= 5 &&
          sample.landmarks.every(
            (frame: any) => Array.isArray(frame) && (frame.length === 21 || frame.length === 42) &&
              frame.length === sign.samples[0].landmarks[0].length && frame.every(isPoint)
          )
      )
  );
}

/** Allocate fresh keys for conflicts without mutating a backup or the local library. */
export function allocateImportKeys(incoming: BackupSign[], existingSigns: string[], existingSamples: string[],
  prefix = 'copy_'): BackupSign[] {
  const signs = new Set(existingSigns);
  const samples = new Set(existingSamples);
  function allocate(used: Set<string>, id: string) {
    let candidate = id;
    let suffix = 0;
    while (used.has(candidate)) {
      candidate = prefix + (suffix ? suffix + '_' : '') + id;
      suffix++;
    }
    used.add(candidate);
    return candidate;
  }

  return incoming.map(sign => {
    const id = allocate(signs, sign.id);
    return {
      ...sign, id, sampleCount: sign.samples.length,
      samples: sign.samples.map(sample => ({ ...sample, signId: id, id: allocate(samples, sample.id) })),
    };
  });
}
