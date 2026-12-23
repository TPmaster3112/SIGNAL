import type { UzslLandmarkDataset } from '../services/uzslLandmarkDataset';

export const DATASET_INTEGRITY_SCHEMA_VERSION = 1;
export const IDENTITY_CLASS_MANIFEST_SCHEMA_VERSION = 1;

export type UzslDatasetSplitName = 'train' | 'validation' | 'test';

export type UzslDataSourceType =
  | 'signal_recorder'
  | 'authorized_external_dataset'
  | 'synthetic_fixture';

export interface UzslSourceProvenanceRecord {
  sourceId: string;
  sourceType: UzslDataSourceType;
  verified: boolean;
  verificationRef?: string;
  synthetic?: boolean;
}

export type UzslPermissionBasis = 'explicit_permission' | 'verified_license';
export type UzslPermissionStatus = 'active' | 'revoked' | 'pending' | 'unknown';

export interface UzslPermissionRecord {
  permissionId: string;
  sourceId: string;
  basis: UzslPermissionBasis;
  status: UzslPermissionStatus;
  verified: boolean;
  mlTrainingPermitted: boolean;
  licenseId?: string;
  licenseName?: string;
  licenseVerified?: boolean;
  grantedAt?: string;
  revokedAt?: string;
}

export type UzslConsentStatus = 'granted' | 'revoked' | 'pending' | 'missing';

export interface UzslConsentRecord {
  consentRecordId: string;
  participantPseudonym: string;
  status: UzslConsentStatus;
  verified: boolean;
  scope?: 'landmark_training';
  grantedAt?: string;
  revokedAt?: string;
}

export interface UzslDatasetAuthorizationRecords {
  sources: UzslSourceProvenanceRecord[];
  permissions: UzslPermissionRecord[];
  consents: UzslConsentRecord[];
}

export interface UzslPreprocessingConfig {
  schemaVersion: string;
  rawVectorSize: 1662;
  sequenceFrames: 32;
  featureChannels: 708;
  resampling: 'timestamp_linear';
}

export interface UzslSplitPolicy {
  strategy: 'participant_separated';
  seed: number;
  trainRatio: number;
  validationRatio: number;
  testRatio: number;
  allowParticipantLeakage: false;
}

export interface UzslIdentityClassEntry {
  outputIndex: number;
  classId: string;
  dictionaryConceptId: string;
  signDefinitionId: string;
  recognitionClassId: string;
  gloss: string;
  isBaseline: boolean;
  reviewStatus: 'approved' | 'pending' | 'rejected';
  reviewedBy: string;
  description?: string;
}

export interface UzslIdentityClassManifest {
  schema: 'signal.uzsl.identity-class-manifest';
  schemaVersion: 1;
  language: 'uzsl';
  manifestVersion: string;
  reviewedBy: string;
  baselineCheckpointSha256: string;
  classes: UzslIdentityClassEntry[];
}

export interface UzslDatasetIntegrityInput {
  schema: 'signal.uzsl.dataset-integrity-input';
  schemaVersion: 1;
  datasetId: string;
  datasetVersion: string;
  dataset: UzslLandmarkDataset;
  classManifest: UzslIdentityClassManifest;
  authorization: UzslDatasetAuthorizationRecords;
  preprocessing?: UzslPreprocessingConfig;
  splitPolicy?: UzslSplitPolicy;
  synthetic?: boolean;
}

export interface UzslSampleIntegrityRecord {
  sampleId: string;
  utteranceId: string;
  sessionId: string;
  segmentIndex: number;
  participantPseudonym: string;
  classId: string;
  signDefinitionId: string;
  recognitionClassId: string;
  outputIndex: number;
  frameCount: number;
  handVisibleFrameCount: number;
  usableFrameCount: number;
  contentHash: string;
  split: UzslDatasetSplitName | null;
  sourceId: string;
  permissionId: string;
  consentRecordId: string | null;
}

export interface UzslDuplicateSampleOccurrence {
  sampleId: string;
  utteranceId: string;
  segmentIndex: number;
  participantPseudonym: string;
}

export interface UzslDuplicateSampleGroup {
  contentHash: string;
  sampleIds: string[];
  utteranceIds: string[];
  occurrences: UzslDuplicateSampleOccurrence[];
}

export interface UzslDatasetQualityReport {
  valid: boolean;
  trainingEligible: boolean;
  synthetic: boolean;
  errors: string[];
  schemaErrors: string[];
  finiteNumberErrors: string[];
  frameChannelErrors: string[];
  handVisibilityErrors: string[];
  minimumUsableFrameErrors: string[];
  identityErrors: string[];
  authorizationErrors: string[];
  duplicateErrors: string[];
  splitErrors: string[];
  usableSampleCount: number;
  participantCount: number;
  sampleRecords: UzslSampleIntegrityRecord[];
  duplicateGroups: UzslDuplicateSampleGroup[];
}

export interface UzslParticipantSplitResult {
  ok: boolean;
  errors: string[];
  ratiosBasisPoints: {
    train: number;
    validation: number;
    test: number;
  };
  counts: {
    train: number;
    validation: number;
    test: number;
  };
  participantsBySplit: {
    train: string[];
    validation: string[];
    test: string[];
  };
  assignments: Record<string, UzslDatasetSplitName>;
}

export interface UzslManifestSourceReference {
  sourceId: string;
  sourceType: UzslDataSourceType;
  verified: true;
  permissionId: string;
  authorizationBasis: UzslPermissionBasis;
  permissionStatus: 'active';
  licenseId: string | null;
  licenseVerified: boolean;
}

export interface UzslManifestConsentReference {
  consentRecordId: string;
  participantPseudonym: string;
  status: 'granted';
  verified: true;
}

export interface UzslManifestSampleEntry {
  sampleId: string;
  utteranceId: string;
  sessionId: string;
  participantPseudonym: string;
  classId: string;
  signDefinitionId: string;
  recognitionClassId: string;
  outputIndex: number;
  frameCount: number;
  split: UzslDatasetSplitName;
  sourceId: string;
  permissionId: string;
  consentRecordId: string;
}

export interface UzslDatasetIntegrityManifest {
  schema: 'signal.uzsl.dataset-integrity-manifest';
  schemaVersion: 1;
  datasetId: string;
  datasetVersion: string;
  synthetic: boolean;
  trainingEligible: boolean;
  classManifest: UzslIdentityClassManifest;
  samples: UzslManifestSampleEntry[];
  authorizedSampleIds: string[];
  sampleCount: number;
  participantCount: number;
  classDistribution: Record<string, number>;
  sources: UzslManifestSourceReference[];
  consents: UzslManifestConsentReference[];
  splitAssignments: Record<string, UzslDatasetSplitName>;
  participantSplitAssignments: Record<string, UzslDatasetSplitName>;
  splits: {
    strategy: 'participant_separated';
    seed: number;
    ratiosBasisPoints: {
      train: number;
      validation: number;
      test: number;
    };
    counts: {
      train: number;
      validation: number;
      test: number;
    };
    participantsBySplit: {
      train: string[];
      validation: string[];
      test: string[];
    };
    sampleCountsBySplit: {
      train: number;
      validation: number;
      test: number;
    };
  };
  preprocessing: UzslPreprocessingConfig;
  contentHashes: {
    datasetSha256: string;
    classManifestSha256: string;
    sampleContentSha256: Record<string, string>;
    // Present together on private records rebuilt by the offline training intake.
    sampleXYSha256?: Record<string, string>;
    sampleModelInputSha256?: Record<string, string>;
    samplesSha256: string;
  };
  splitPlan?: { seed: number; previousIntegritySha256: string[]; assignmentsSha256: string };
  reviewSha256?: string;
  manifestSha256: string;
}

export interface UzslDatasetIntegrityBuildResult {
  ok: boolean;
  errors: string[];
  report: UzslDatasetQualityReport;
  manifest?: UzslDatasetIntegrityManifest;
}
