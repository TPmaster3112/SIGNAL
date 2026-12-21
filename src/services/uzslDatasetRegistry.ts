import datasetRegistryJson from '../data/uzslDatasetRegistry.json';
import { verifyDatasetIntegrityManifest } from './uzslDatasetIntegrity';
import type {
  UzSLDatasetComparisonReport,
  UzSLDatasetLifecycleStatus,
  UzSLDatasetRegistryEntry,
  UzSLDatasetRegistryExport,
} from '../types/uzslDatasetRegistry';
import type { UzslDatasetIntegrityManifest } from '../types/uzslDatasetIntegrity';

export const DATASET_REGISTRY_DATA_VERSION = 'v4.0.0';
export const INITIAL_DATASET_REGISTRY = datasetRegistryJson as UzSLDatasetRegistryEntry[];

export const DATASET_LIFECYCLE_ORDER: readonly UzSLDatasetLifecycleStatus[] = [
  'draft',
  'imported',
  'validated',
  'approved_for_training',
  'archived',
];

const VALID_DATASET_STATUSES = new Set<UzSLDatasetLifecycleStatus>(DATASET_LIFECYCLE_ORDER);
const SHA256_REGEX = /^[a-f0-9]{64}$/i;

export function validateDatasetIntegrityBinding(
  entry: UzSLDatasetRegistryEntry,
  manifest: UzslDatasetIntegrityManifest
): string[] {
  const errors: string[] = [];
  if (!entry || typeof entry !== 'object') return ['Dataset registry entry must be an object'];
  if (!manifest || typeof manifest !== 'object') return ['Integrity manifest must be an object'];

  errors.push(...verifyDatasetIntegrityManifest(manifest));

  if (manifest.datasetId !== entry.datasetId) {
    errors.push(`Integrity manifest datasetId "${manifest.datasetId}" does not match "${entry.datasetId}"`);
  }
  if (manifest.datasetVersion !== entry.datasetVersion) {
    errors.push(
      `Integrity manifest datasetVersion "${manifest.datasetVersion}" does not match "${entry.datasetVersion}"`
    );
  }
  if (manifest.sampleCount !== entry.sampleCount) {
    errors.push(`Integrity manifest sampleCount ${manifest.sampleCount} does not match registry ${entry.sampleCount}`);
  }
  if (manifest.participantCount !== entry.participantCount) {
    errors.push(
      `Integrity manifest participantCount ${manifest.participantCount} does not match registry ${entry.participantCount}`
    );
  }
  if (manifest.manifestSha256 !== entry.sha256) {
    errors.push('Registry sha256 does not match integrity manifest manifestSha256');
  }
  if (manifest.classManifest && Array.isArray(manifest.classManifest.classes)) {
    const manifestClassIds = manifest.classManifest.classes.map((c) => c.classId);
    if (manifestClassIds.length !== entry.classManifest.length ||
        !manifestClassIds.every((id, index) => id === entry.classManifest[index])) {
      errors.push('Registry classManifest does not match the integrity manifest class ordering');
    }
  }
  if (manifest.splits?.strategy !== 'participant_separated') {
    errors.push('Integrity manifest splits must be participant_separated');
  }
  if ((entry.status === 'validated' || entry.status === 'approved_for_training') && !manifest.trainingEligible) {
    errors.push(`Dataset status "${entry.status}" requires a trainingEligible integrity manifest`);
  }
  if (entry.status === 'approved_for_training' && !entry.participantSeparated) {
    errors.push('Training approval requires participantSeparated=true');
  }
  return errors;
}

export function validateDatasetRegistryEntryWithIntegrity(
  entry: unknown,
  manifest: UzslDatasetIntegrityManifest | null | undefined
): string[] {
  const errors = validateDatasetRegistryEntry(entry);
  if (!manifest) return errors;
  if (!entry || typeof entry !== 'object') return errors;
  errors.push(...validateDatasetIntegrityBinding(entry as UzSLDatasetRegistryEntry, manifest));
  return errors;
}

export function validateDatasetRegistryEntry(entry: unknown): string[] {
  const errors: string[] = [];
  if (!entry || typeof entry !== 'object') return ['Dataset entry must be an object'];
  const d = entry as Partial<UzSLDatasetRegistryEntry>;

  if (!d.datasetId?.trim()) errors.push('datasetId is required');
  if (!d.datasetVersion?.trim()) errors.push('datasetVersion is required');
  if (!d.vocabularyManifestVersion?.trim()) errors.push('vocabularyManifestVersion is required');
  if (!Array.isArray(d.classManifest)) errors.push('classManifest must be an array');
  if (d.sequenceLength !== 32) errors.push('sequenceLength must be 32 for current pipeline');
  if (d.featureDimensions !== 708) errors.push('featureDimensions must be 708');
  if (d.rawVectorSize !== 1662) errors.push('rawVectorSize must be 1662');
  if (!Number.isInteger(d.sampleCount) || (d.sampleCount ?? -1) < 0) {
    errors.push('sampleCount must be a non-negative integer');
  }
  if (!Number.isInteger(d.participantCount) || (d.participantCount ?? -1) < 0) {
    errors.push('participantCount must be a non-negative integer');
  }
  if (!d.sha256 || !SHA256_REGEX.test(d.sha256)) {
    errors.push('sha256 must be a 64-character hex digest');
  }
  if (!d.status || !VALID_DATASET_STATUSES.has(d.status)) {
    errors.push('Invalid dataset status');
  }

  if (!d.provenance || typeof d.provenance !== 'object') {
    errors.push('provenance metadata is required');
  } else {
    if ((d.provenance.biometricPiiStored as unknown) !== false) {
      errors.push('provenance.biometricPiiStored must be false');
    }
    if ((d.provenance.rawVideoStored as unknown) !== false) {
      errors.push('provenance.rawVideoStored must be false');
    }
    if (Array.isArray(d.provenance.sampleRefs)) {
      const seenSamples = new Set<string>();
      for (const ref of d.provenance.sampleRefs) {
        if (!ref.sampleId?.trim() || !ref.participantId?.trim()) {
          errors.push('Each sampleRef requires sampleId and participantId');
          break;
        }
        if (seenSamples.has(ref.sampleId)) {
          errors.push(`Duplicate sampleId in provenance: ${ref.sampleId}`);
        }
        seenSamples.add(ref.sampleId);
      }
    }
  }

  if (d.status === 'validated' || d.status === 'approved_for_training') {
    if ((d.sampleCount ?? 0) === 0) {
      errors.push(`Dataset ${d.datasetId} cannot be ${d.status} with 0 samples`);
    }
    if ((d.participantCount ?? 0) < 3) {
      errors.push(`Dataset ${d.datasetId} requires at least 3 participants for ${d.status}`);
    }
    if (!d.provenance?.consentVerified) {
      errors.push(`Dataset ${d.datasetId} requires consentVerified=true for ${d.status}`);
    }
    if (!d.validationReportRef?.trim()) {
      errors.push(`Dataset ${d.datasetId} requires validationReportRef for ${d.status}`);
    }
  }

  return errors;
}

export function validateDatasetRegistryCollection(entries: unknown): string[] {
  if (!Array.isArray(entries)) return ['Dataset registry must be an array'];
  const errors: string[] = [];
  const seenKeys = new Set<string>();
  entries.forEach((item, idx) => {
    const itemErrors = validateDatasetRegistryEntry(item);
    itemErrors.forEach((e) => errors.push(`datasets[${idx}]: ${e}`));
    if (item && typeof item === 'object') {
      const d = item as Partial<UzSLDatasetRegistryEntry>;
      const key = `${d.datasetId}::${d.datasetVersion}`;
      if (seenKeys.has(key)) errors.push(`Duplicate datasetId+version: ${key}`);
      seenKeys.add(key);
    }
  });
  return errors;
}

export function canTransitionDatasetStatus(
  entry: UzSLDatasetRegistryEntry,
  to: UzSLDatasetLifecycleStatus,
  context: { expectedSha256?: string; reviewerApproved?: boolean } = {}
): { allowed: boolean; reason?: string } {
  if (entry.status === to) return { allowed: false, reason: 'Dataset is already at this status.' };
  if (entry.status === 'archived') {
    return { allowed: false, reason: 'Archived datasets cannot transition to another status.' };
  }
  if (to === 'archived') return { allowed: true };

  const fromIdx = DATASET_LIFECYCLE_ORDER.indexOf(entry.status);
  const toIdx = DATASET_LIFECYCLE_ORDER.indexOf(to);
  if (toIdx !== fromIdx + 1) {
    return {
      allowed: false,
      reason: `Cannot skip dataset lifecycle stages: "${entry.status}" must advance to "${DATASET_LIFECYCLE_ORDER[fromIdx + 1]}" before "${to}".`,
    };
  }

  if (to === 'imported' && entry.sampleCount === 0) {
    return { allowed: false, reason: 'Cannot mark empty dataset (0 samples) as imported.' };
  }

  if (to === 'validated') {
    if (entry.sampleCount === 0 || entry.participantCount < 3 || !entry.provenance.consentVerified) {
      return {
        allowed: false,
        reason: 'Validation requires sampleCount > 0, participantCount >= 3, and consentVerified=true.',
      };
    }
    if (!entry.validationReportRef?.trim()) {
      return { allowed: false, reason: 'Validation requires a validationReportRef.' };
    }
    if (context.expectedSha256 && entry.sha256 !== context.expectedSha256) {
      return { allowed: false, reason: 'SHA-256 integrity mismatch.' };
    }
  }

  if (to === 'approved_for_training') {
    if (!entry.participantSeparated) {
      return { allowed: false, reason: 'Training approval requires participantSeparated=true.' };
    }
    if (!context.reviewerApproved) {
      return { allowed: false, reason: 'Training approval requires explicit reviewerApproved=true.' };
    }
  }

  return { allowed: true };
}

export function transitionDatasetStatus(
  entry: UzSLDatasetRegistryEntry,
  to: UzSLDatasetLifecycleStatus,
  context: { expectedSha256?: string; reviewerApproved?: boolean } = {}
): { ok: true; entry: UzSLDatasetRegistryEntry } | { ok: false; error: string } {
  const check = canTransitionDatasetStatus(entry, to, context);
  if (!check.allowed) {
    return { ok: false, error: check.reason || 'Transition rejected.' };
  }
  return { ok: true, entry: { ...entry, status: to } };
}

export function compareDatasetVersions(
  base: UzSLDatasetRegistryEntry,
  target: UzSLDatasetRegistryEntry
): UzSLDatasetComparisonReport {
  const baseClasses = new Set(base.classManifest);
  const targetClasses = new Set(target.classManifest);
  const addedClasses = target.classManifest.filter((c) => !baseClasses.has(c)).sort();
  const removedClasses = base.classManifest.filter((c) => !targetClasses.has(c)).sort();

  const allClasses = new Set([...base.classManifest, ...target.classManifest]);
  const classBalanceChanges: Record<string, { before: number; after: number; delta: number }> = {};
  for (const cls of [...allClasses].sort()) {
    const before = base.classDistribution[cls] ?? 0;
    const after = target.classDistribution[cls] ?? 0;
    if (before !== after) {
      classBalanceChanges[cls] = { before, after, delta: after - before };
    }
  }

  const metadataChanges: string[] = [];
  if (base.vocabularyManifestVersion !== target.vocabularyManifestVersion) {
    metadataChanges.push(
      `vocabularyManifestVersion: ${base.vocabularyManifestVersion} -> ${target.vocabularyManifestVersion}`
    );
  }
  if (base.participantCount !== target.participantCount) {
    metadataChanges.push(`participantCount: ${base.participantCount} -> ${target.participantCount}`);
  }
  if (base.sha256 !== target.sha256) {
    metadataChanges.push(`sha256 changed`);
  }

  const validationDifferences: string[] = [];
  if (base.status !== target.status) {
    validationDifferences.push(`status: ${base.status} -> ${target.status}`);
  }
  if (base.validationReportRef !== target.validationReportRef) {
    validationDifferences.push(
      `validationReportRef: ${base.validationReportRef ?? 'none'} -> ${target.validationReportRef ?? 'none'}`
    );
  }

  return {
    baseVersion: base.datasetVersion,
    targetVersion: target.datasetVersion,
    addedClasses,
    removedClasses,
    addedSamples: Math.max(0, target.sampleCount - base.sampleCount),
    removedSamples: Math.max(0, base.sampleCount - target.sampleCount),
    classBalanceChanges,
    metadataChanges,
    validationDifferences,
  };
}

export function exportDatasetRegistry(
  datasets: UzSLDatasetRegistryEntry[]
): UzSLDatasetRegistryExport {
  return {
    schema: 'signal.uzsl.dataset-registry',
    schemaVersion: 1,
    dataVersion: DATASET_REGISTRY_DATA_VERSION,
    baselineManifestVersion: 'baseline-50-v1',
    datasets: [...datasets].sort(
      (a, b) => a.datasetId.localeCompare(b.datasetId) || a.datasetVersion.localeCompare(b.datasetVersion)
    ),
  };
}
