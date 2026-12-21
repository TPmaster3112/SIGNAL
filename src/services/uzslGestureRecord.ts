import type {
  UzSLGestureDocumentationSummary,
  UzSLGestureRecord,
  UzSLGestureReviewStatus,
} from '../types/uzslGestureRecord';
import type { UzSLEntry } from '../types/uzslVocabulary';

export const GESTURE_RECORD_DATA_VERSION = 'v3.0.0';

const VALID_REVIEW_STATUSES = new Set<UzSLGestureReviewStatus>([
  'not_documented',
  'awaiting_expert_review',
  'reviewed',
  'rejected',
  'conflicting_evidence',
]);

const VALID_HANDEDNESS = new Set([
  'one_handed',
  'two_handed_symmetric',
  'two_handed_asymmetric',
  'unspecified',
]);

const VALID_DOMINANT_HAND = new Set(['right', 'left', 'either', 'unspecified']);

export function createUndocumentedGestureRecord(entry: UzSLEntry): UzSLGestureRecord {
  return {
    schema: 'signal.uzsl.gesture-record',
    schemaVersion: 1,
    dataVersion: GESTURE_RECORD_DATA_VERSION,
    conceptId: entry.id,
    reviewStatus: 'not_documented',
    handedness: 'unspecified',
    dominantHand: 'unspecified',
    signVariants: [],
    regionalVariants: [],
    alternativeGlosses: [],
    sourceReferences: [],
    provenance: {
      consentRequired: true,
      consentVerified: false,
      biometricStoragePermitted: false,
      rawVideoStored: false,
    },
    versionHistory: [],
  };
}

export function validateGestureRecord(
  value: unknown,
  knownConceptIds?: ReadonlySet<string>
): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['Gesture record must be an object'];
  const rec = value as Partial<UzSLGestureRecord>;

  if (rec.schema !== 'signal.uzsl.gesture-record' || rec.schemaVersion !== 1) {
    errors.push('Unsupported gesture record schema or schemaVersion');
  }
  if (!rec.conceptId?.trim()) {
    errors.push('conceptId is required');
  } else if (knownConceptIds && !knownConceptIds.has(rec.conceptId)) {
    errors.push(`Unknown conceptId: ${rec.conceptId}`);
  }
  if (!rec.reviewStatus || !VALID_REVIEW_STATUSES.has(rec.reviewStatus)) {
    errors.push('Invalid reviewStatus');
  }
  if (!rec.handedness || !VALID_HANDEDNESS.has(rec.handedness)) {
    errors.push('Invalid handedness value');
  }
  if (!rec.dominantHand || !VALID_DOMINANT_HAND.has(rec.dominantHand)) {
    errors.push('Invalid dominantHand value');
  }

  if (!rec.provenance || typeof rec.provenance !== 'object') {
    errors.push('provenance metadata is required');
  } else {
    if (rec.provenance.consentRequired !== true) {
      errors.push('provenance.consentRequired must be true');
    }
    if ((rec.provenance.rawVideoStored as unknown) !== false) {
      errors.push('provenance.rawVideoStored must be false (metadata schema only)');
    }
    if ((rec.provenance.biometricStoragePermitted as unknown) !== false) {
      errors.push('provenance.biometricStoragePermitted must be false');
    }
  }

  if (rec.annotations && typeof rec.annotations === 'object') {
    for (const [key, val] of Object.entries(rec.annotations)) {
      if (val !== undefined && (typeof val !== 'string' || !val.trim())) {
        errors.push(`annotations.${key} must be a non-empty string when provided`);
      }
    }
  }

  if (rec.reviewStatus === 'reviewed') {
    if (!rec.reviewedGloss?.trim()) {
      errors.push('reviewed record requires reviewedGloss');
    }
    if (!rec.reviewer?.reviewerId?.trim()) {
      errors.push('reviewed record requires reviewer.reviewerId');
    }
    if (!Array.isArray(rec.sourceReferences) || rec.sourceReferences.length === 0) {
      errors.push('reviewed record requires at least one sourceReference');
    }
    if (rec.provenance?.consentVerified !== true) {
      errors.push('reviewed record requires provenance.consentVerified=true');
    }
  }

  if (rec.reviewStatus === 'conflicting_evidence') {
    if (!rec.reviewer?.notes?.trim()) {
      errors.push('conflicting_evidence record requires reviewer.notes explaining the conflict');
    }
  }

  if (rec.reviewStatus === 'not_documented' && rec.annotations && Object.values(rec.annotations).some(Boolean)) {
    errors.push('not_documented record must not contain gesture annotations');
  }

  return errors;
}

export function summarizeGestureDocumentation(
  records: UzSLGestureRecord[],
  totalConcepts: number
): UzSLGestureDocumentationSummary {
  let documentedCount = 0;
  let awaitingReviewCount = 0;
  let conflictingEvidenceCount = 0;
  let rejectedCount = 0;

  for (const rec of records) {
    switch (rec.reviewStatus) {
      case 'reviewed':
        documentedCount += 1;
        break;
      case 'awaiting_expert_review':
        awaitingReviewCount += 1;
        break;
      case 'conflicting_evidence':
        conflictingEvidenceCount += 1;
        break;
      case 'rejected':
        rejectedCount += 1;
        break;
      default:
        break;
    }
  }

  const tracked = documentedCount + awaitingReviewCount + conflictingEvidenceCount + rejectedCount;
  const notDocumentedCount = Math.max(0, totalConcepts - tracked);

  return {
    totalConcepts,
    documentedCount,
    awaitingReviewCount,
    conflictingEvidenceCount,
    rejectedCount,
    notDocumentedCount,
  };
}
