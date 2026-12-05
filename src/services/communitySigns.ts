import type { SignalBackup, BackupSign, BackupSample, BackupPoint } from './backup';

export type { BackupSign, BackupSample, BackupPoint } from './backup';

export interface CommunitySignMetadata {
  id: string;
  name: string;
  languageCode: string;
  languageName: string;
  description: string;
  author?: string;
  authorId?: string;
  version: string;
  createdAt: number;
  updatedAt: number;
  tags: string[];
  license: string;
  licenseUrl?: string;
  sourceUrl?: string;
  signCount: number;
  sampleCount: number;
  thumbnail?: string;
}

export interface CommunitySignPackage {
  metadata: CommunitySignMetadata;
  signs: BackupSign[];
  exportedAt: string;
  formatVersion: '1.0';
}

export const COMMUNITY_SIGN_FORMAT_VERSION = '1.0';

export function createCommunitySignPackage(
  metadata: Omit<
    CommunitySignMetadata,
    'id' | 'signCount' | 'sampleCount' | 'createdAt' | 'updatedAt'
  >,
  signs: BackupSign[]
): CommunitySignPackage {
  const now = Date.now();
  let totalSamples = 0;
  signs.forEach((sign) => {
    totalSamples += sign.samples.length;
  });

  return {
    metadata: {
      ...metadata,
      id: `community-${metadata.languageCode}-${Date.now()}`,
      signCount: signs.length,
      sampleCount: totalSamples,
      createdAt: now,
      updatedAt: now,
    },
    signs,
    exportedAt: new Date().toISOString(),
    formatVersion: COMMUNITY_SIGN_FORMAT_VERSION,
  };
}

export function validateCommunitySignPackage(value: unknown): value is CommunitySignPackage {
  if (!value || typeof value !== 'object') return false;
  const pkg = value as Record<string, unknown>;

  if (pkg.formatVersion !== COMMUNITY_SIGN_FORMAT_VERSION) return false;
  if (!pkg.metadata || typeof pkg.metadata !== 'object') return false;
  if (!Array.isArray(pkg.signs)) return false;
  if (typeof pkg.exportedAt !== 'string') return false;

  const meta = pkg.metadata as Record<string, unknown>;
  if (
    typeof meta.id !== 'string' ||
    typeof meta.name !== 'string' ||
    typeof meta.languageCode !== 'string' ||
    typeof meta.languageName !== 'string' ||
    typeof meta.description !== 'string' ||
    typeof meta.version !== 'string' ||
    typeof meta.createdAt !== 'number' ||
    typeof meta.updatedAt !== 'number' ||
    !Array.isArray(meta.tags) ||
    typeof meta.license !== 'string' ||
    typeof meta.signCount !== 'number' ||
    typeof meta.sampleCount !== 'number'
  ) {
    return false;
  }

  return pkg.signs.every((sign: unknown) => validateBackupSign(sign));
}

function validateBackupSign(value: unknown): value is BackupSign {
  if (!value || typeof value !== 'object') return false;
  const sign = value as Record<string, unknown>;

  if (typeof sign.id !== 'string' || !sign.id) return false;
  if (typeof sign.label !== 'string' || sign.label.length > 100) return false;
  if (typeof sign.meaning !== 'string' || sign.meaning.length > 500) return false;
  if (typeof sign.category !== 'string') return false;
  if (typeof sign.createdAt !== 'number' || typeof sign.updatedAt !== 'number') return false;
  if (!Array.isArray(sign.samples)) return false;

  return sign.samples.every(validateBackupSample);
}

function validateBackupSample(value: unknown): value is BackupSample {
  if (!value || typeof value !== 'object') return false;
  const sample = value as Record<string, unknown>;

  if (typeof sample.id !== 'string' || !sample.id) return false;
  if (typeof sample.signId !== 'string') return false;
  if (typeof sample.timestamp !== 'number' || typeof sample.duration !== 'number') return false;
  if (!Array.isArray(sample.landmarks) || sample.landmarks.length < 5) return false;

  return sample.landmarks.every(validateBackupFrame);
}

function validateBackupFrame(value: unknown): value is BackupPoint[] {
  if (!Array.isArray(value) || value.length < 21) return false;
  return value.every((point) => {
    if (Array.isArray(point)) return point.length >= 3 && point.slice(0, 3).every(Number.isFinite);
    if (typeof point === 'object' && point !== null) {
      const p = point as Record<string, unknown>;
      return (
        typeof p.x === 'number' &&
        typeof p.y === 'number' &&
        typeof p.z === 'number' &&
        Number.isFinite(p.x) &&
        Number.isFinite(p.y) &&
        Number.isFinite(p.z)
      );
    }
    return false;
  });
}

export function exportCommunitySignsToJson(package_: CommunitySignPackage): string {
  return JSON.stringify(package_, null, 2);
}

export function importCommunitySignsFromJson(json: string): CommunitySignPackage | null {
  try {
    const parsed = JSON.parse(json);
    if (validateCommunitySignPackage(parsed)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function mergeCommunitySigns(
  existingSigns: BackupSign[],
  communityPackage: CommunitySignPackage,
  options: { overwrite?: boolean; prefix?: string } = {}
): BackupSign[] {
  const { overwrite = false, prefix = 'community_' } = options;
  const existingIds = new Set(existingSigns.map((s) => s.id));
  const result = [...existingSigns];

  for (const communitySign of communityPackage.signs) {
    let newSign = { ...communitySign };

    if (existingIds.has(newSign.id)) {
      if (overwrite) {
        const idx = result.findIndex((s) => s.id === newSign.id);
        if (idx >= 0) result[idx] = newSign;
      } else {
        newSign = { ...newSign, id: `${prefix}${newSign.id}` };
        result.push(newSign);
      }
    } else {
      result.push(newSign);
    }
  }

  return result;
}

export async function downloadCommunitySignPackage(package_: CommunitySignPackage): Promise<void> {
  const json = exportCommunitySignsToJson(package_);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${package_.metadata.id}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function createCommunitySignPackageFromFile(
  file: File
): Promise<CommunitySignPackage | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const json = e.target?.result as string;
      const pkg = importCommunitySignsFromJson(json);
      resolve(pkg);
    };
    reader.onerror = () => resolve(null);
    reader.readAsText(file);
  });
}
