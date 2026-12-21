export type UzSLDatasetLifecycleStatus =
  | 'draft'
  | 'imported'
  | 'validated'
  | 'approved_for_training'
  | 'archived';

export interface UzSLDatasetSampleRef {
  sampleId: string;
  participantId: string;
  sessionId: string;
  classId: string;
  frameCount: number;
  consentConfirmed: true;
}

export interface UzSLDatasetRegistryEntry {
  datasetId: string;
  datasetVersion: string;
  vocabularyManifestVersion: string;
  classManifest: string[];
  featureSchemaVersion: string;
  sequenceLength: number;
  featureDimensions: number;
  rawVectorSize: number;
  sampleCount: number;
  classDistribution: Record<string, number>;
  participantCount: number;
  participantSeparated: boolean;
  provenance: {
    source: string;
    consentVerified: boolean;
    biometricPiiStored: false;
    rawVideoStored: false;
    sampleRefs: UzSLDatasetSampleRef[];
  };
  sha256: string;
  validationReportRef: string | null;
  createdAt: string;
  status: UzSLDatasetLifecycleStatus;
  parentDatasetVersion: string | null;
}

export interface UzSLDatasetComparisonReport {
  baseVersion: string;
  targetVersion: string;
  addedClasses: string[];
  removedClasses: string[];
  addedSamples: number;
  removedSamples: number;
  classBalanceChanges: Record<string, { before: number; after: number; delta: number }>;
  metadataChanges: string[];
  validationDifferences: string[];
}

export interface UzSLDatasetRegistryExport {
  schema: 'signal.uzsl.dataset-registry';
  schemaVersion: 1;
  dataVersion: string;
  baselineManifestVersion: 'baseline-50-v1';
  datasets: UzSLDatasetRegistryEntry[];
}
