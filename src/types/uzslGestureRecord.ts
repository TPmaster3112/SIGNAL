export type UzSLGestureReviewStatus =
  | 'not_documented'
  | 'awaiting_expert_review'
  | 'reviewed'
  | 'rejected'
  | 'conflicting_evidence';

export type UzSLHandedness =
  | 'one_handed'
  | 'two_handed_symmetric'
  | 'two_handed_asymmetric'
  | 'unspecified';

export type UzSLDominantHand = 'right' | 'left' | 'either' | 'unspecified';

export interface UzSLGestureAnnotations {
  handshape?: string;
  handOrientation?: string;
  movement?: string;
  signingLocation?: string;
  nonManualMarkers?: string;
}

export interface UzSLGestureVariant {
  variantId: string;
  region?: string;
  description?: string;
  sourceReference?: string;
}

export interface UzSLGestureReviewerInfo {
  reviewerId?: string;
  role?: 'deaf_signer' | 'uzsl_linguist' | 'interpreter' | 'technical_reviewer';
  reviewedAt?: string;
  notes?: string;
}

export interface UzSLGestureProvenance {
  consentRequired: true;
  consentVerified: boolean;
  biometricStoragePermitted: false;
  rawVideoStored: false;
  sourceCollection?: string;
}

export interface UzSLGestureVersionEntry {
  version: string;
  changedAt: string;
  changedBy: string;
  summary: string;
}

export interface UzSLGestureRecord {
  schema: 'signal.uzsl.gesture-record';
  schemaVersion: 1;
  dataVersion: string;
  conceptId: string;
  reviewedGloss?: string;
  reviewStatus: UzSLGestureReviewStatus;
  annotations?: UzSLGestureAnnotations;
  handedness: UzSLHandedness;
  dominantHand: UzSLDominantHand;
  signVariants: UzSLGestureVariant[];
  regionalVariants: string[];
  alternativeGlosses: string[];
  sourceReferences: string[];
  reviewer?: UzSLGestureReviewerInfo;
  provenance: UzSLGestureProvenance;
  versionHistory: UzSLGestureVersionEntry[];
}

export interface UzSLGestureDocumentationSummary {
  totalConcepts: number;
  documentedCount: number;
  awaitingReviewCount: number;
  conflictingEvidenceCount: number;
  rejectedCount: number;
  notDocumentedCount: number;
}
