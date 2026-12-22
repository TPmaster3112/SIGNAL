import { allocateImportKeys, isValidBackupPayload, type BackupSign } from './backup';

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

  if (!isValidBackupPayload({ signs: pkg.signs })) return false;
  return meta.signCount === pkg.signs.length &&
    meta.sampleCount === pkg.signs.reduce((count, sign) => count + sign.samples.length, 0);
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
  const replaced = new Set(overwrite ? communityPackage.signs.map(s => s.id) : []);
  const kept = existingSigns.filter(sign => !replaced.has(sign.id));
  const incoming = allocateImportKeys(communityPackage.signs, kept.map(s => s.id),
    kept.flatMap(s => s.samples.map(sample => sample.id)), prefix);
  return [...kept, ...incoming];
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
