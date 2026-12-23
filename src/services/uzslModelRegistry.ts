import modelRegistryJson from '../data/uzslModelRegistry.json';
import { UZSL_50_WORDS } from '../data/uzslBaselineVocabulary';
import { BASELINE_CHECKPOINT_SHA256 } from './uzslExpansionEngine';
import { validateEvaluationReport } from './uzslEvaluation';
import type {
  UzSLModelLifecycleStatus,
  UzSLModelRegistryEntry,
} from '../types/uzslModelRegistry';

const BASELINE_IDS = UZSL_50_WORDS.map((w) => w.id);
const SHA256_REGEX = /^[a-f0-9]{64}$/i;

export const MODEL_LIFECYCLE_ORDER: readonly UzSLModelLifecycleStatus[] = [
  'experimental',
  'trained',
  'evaluated',
  'approved',
  'archived',
];

export const INITIAL_MODEL_REGISTRY: UzSLModelRegistryEntry[] = (
  modelRegistryJson as UzSLModelRegistryEntry[]
).map((entry) => ({
  ...entry,
  classManifest: entry.classManifest.length > 0 ? entry.classManifest : [...BASELINE_IDS],
}));

export function validateModelRegistryEntry(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['Model registry entry must be an object'];
  const m = value as Partial<UzSLModelRegistryEntry>;

  if (!m.modelId?.trim() || !m.modelVersion?.trim()) {
    errors.push('modelId and modelVersion are required');
  }
  if (!m.architecture?.trim() || !m.datasetVersion?.trim()) {
    errors.push('architecture and datasetVersion are required');
  }
  if (m.sequenceLength !== 32 || m.inputFeatureSchema !== 'mediapipe-holistic-1662-to-32x708-v1') {
    errors.push('Model input schema must be 32 frames x mediapipe-holistic-1662-to-32x708-v1');
  }
  if (!m.checkpointSha256 || !SHA256_REGEX.test(m.checkpointSha256)) {
    errors.push('checkpointSha256 must be a 64-character hex digest');
  }
  if (!Array.isArray(m.classManifest) || m.classManifest.length < BASELINE_IDS.length) {
    errors.push('classManifest must include at least the 50 baseline classes');
  } else {
    if (m.numClasses !== m.classManifest.length) {
      errors.push('numClasses must equal classManifest.length');
    }
    if (!BASELINE_IDS.every((id, idx) => m.classManifest?.[idx] === id)) {
      errors.push('Model classManifest must preserve the exact 50 baseline classes as prefix');
    }
  }

  if (m.isImmutableBaseline) {
    if (m.checkpointSha256 !== BASELINE_CHECKPOINT_SHA256) {
      errors.push('Immutable baseline checkpointSha256 mismatch');
    }
  } else if (m.approvalStatus === 'approved' || m.approvalStatus === 'evaluated') {
    if (!m.evaluationReport) {
      errors.push(`Non-baseline model ${m.modelId} requires evaluationReport for ${m.approvalStatus}`);
    } else {
      errors.push(
        ...validateEvaluationReport(m.evaluationReport, {
          expectedNumClasses: m.numClasses,
          requireHeldOutSplit: true,
        })
      );
    }
  }

  return errors;
}

export function validateModelRegistryCollection(entries: unknown): string[] {
  if (!Array.isArray(entries)) return ['Model registry must be an array'];
  const errors: string[] = [];
  const seen = new Set<string>();
  entries.forEach((item, idx) => {
    validateModelRegistryEntry(item).forEach((e) => errors.push(`models[${idx}]: ${e}`));
    if (item && typeof item === 'object') {
      const m = item as Partial<UzSLModelRegistryEntry>;
      const key = `${m.modelId}::${m.modelVersion}`;
      if (seen.has(key)) errors.push(`Duplicate modelId+modelVersion: ${key}`);
      seen.add(key);
    }
  });
  return errors;
}

export function canTransitionModelStatus(
  entry: UzSLModelRegistryEntry,
  to: UzSLModelLifecycleStatus
): { allowed: boolean; reason?: string } {
  if (entry.isImmutableBaseline) {
    return { allowed: false, reason: 'Immutable baseline model lifecycle cannot be modified.' };
  }
  if (entry.approvalStatus === to) {
    return { allowed: false, reason: 'Model is already at this status.' };
  }
  if (entry.approvalStatus === 'archived') {
    return { allowed: false, reason: 'Archived models cannot transition.' };
  }
  if (to === 'archived') return { allowed: true };

  const fromIdx = MODEL_LIFECYCLE_ORDER.indexOf(entry.approvalStatus);
  const toIdx = MODEL_LIFECYCLE_ORDER.indexOf(to);
  if (toIdx !== fromIdx + 1) {
    return {
      allowed: false,
      reason: `Cannot skip model lifecycle stages: "${entry.approvalStatus}" -> "${to}".`,
    };
  }
  if ((to === 'evaluated' || to === 'approved') && !entry.evaluationReport) {
    return { allowed: false, reason: 'Evaluation report is required.' };
  }
  if (to === 'approved' && entry.compatibilityStatus !== 'compatible') {
    return { allowed: false, reason: 'Model must pass compatibility checks before approval.' };
  }
  return { allowed: true };
}
