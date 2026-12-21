import type { UzSLDatasetRegistryEntry } from './uzslDatasetRegistry';
import type { UzslDatasetIntegrityManifest } from './uzslDatasetIntegrity';
import type { UzSLEvaluationReport, UzSLModelRegistryEntry } from './uzslModelRegistry';
import type {
  UzSLOpenSetConfig,
  UzSLScalableArchitectureFamily,
  UzSLScalableClassManifest,
  UzSLVocabularyPartitionStrategy,
} from './uzslScalableArchitectureV6';
import type { UzSLTrainingConfig } from './uzslTrainingConfig';

export const PIPELINE_VERSION = 'v5.0.0';

export const PIPELINE_STAGES = [
  'dataset_verification',
  'dataset_manifest_resolution',
  'vocabulary_class_index_verification',
  'feature_schema_verification',
  'participant_split_verification',
  'training_config_validation',
  'resource_estimation',
  'training_execution_adapter',
  'checkpoint_artifact_validation',
  'evaluation',
  'experiment_report_generation',
  'model_registry_integration',
] as const;

export type UzSLPipelineStage = (typeof PIPELINE_STAGES)[number];

export type UzSLPipelineStageStatus =
  | 'pending'
  | 'passed'
  | 'failed'
  | 'skipped_dry_run'
  | 'blocked';

export type UzSLExecutionMode = 'dry_run' | 'offline_worker' | 'future_remote_worker';

export interface UzSLPipelineStageResult {
  stage: UzSLPipelineStage;
  status: UzSLPipelineStageStatus;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  errors: string[];
  isSimulated: boolean;
}

export interface UzSLResourceEstimate {
  isEstimate: true;
  hardwareProfile: UzSLTrainingConfig['hardwareProfile'];
  datasetSamples: number;
  numClasses: number;
  sequenceLength: number;
  featureDimensions: number;
  estimatedDatasetMemoryMb: number;
  estimatedModelMemoryMb: number;
  estimatedPeakRamMb: number;
  estimatedStorageMb: number;
  cpuCompatible: boolean;
  gpuRecommended: boolean;
  local4GbTrainingAllowed: false;
  workloadNote: string;
}

export type UzSLArtifactKind =
  | 'checkpoint'
  | 'training_log'
  | 'evaluation_report'
  | 'config_snapshot'
  | 'dataset_manifest';

export interface UzSLArtifactManifestEntry {
  artifactId: string;
  kind: UzSLArtifactKind;
  pathOrRef: string;
  format: string;
  sizeBytes: number;
  sha256: string;
  classCount?: number;
  compatibilityStatus: 'verified' | 'invalid' | 'not_generated';
  errors: string[];
}

export interface UzSLExperimentRecord {
  schema: 'signal.uzsl.experiment-record';
  schemaVersion: 1;
  pipelineVersion: string;
  experimentId: string;
  experimentVersion: string;
  datasetVersion: string;
  datasetSha256: string;
  vocabularyManifestHash: string;
  trainingConfigHash: string;
  architectureId: string;
  featureSchemaVersion: string;
  classManifest: string[];
  randomSeed: number;
  executionMode: UzSLExecutionMode;
  didTrainRealWeights: boolean;
  stageStatuses: Record<UzSLPipelineStage, UzSLPipelineStageStatus>;
  artifactHashes: Record<string, string>;
  evaluationReportRef: string | null;
  resourceEstimate: UzSLResourceEstimate;
  createdAt: string;
  finalized: boolean;
  provenance: {
    baselineManifestVersion: 'baseline-50-v1';
    baselineCheckpointSha256: string;
    requiresRealConsentedData: true;
  };
  v6Spec?: {
    architectureId: UzSLScalableArchitectureFamily;
    architectureVersion: string;
    classManifestVersion: string;
    classManifestHash: string;
    partitionStrategy: UzSLVocabularyPartitionStrategy;
    openSetThresholdSource: string;
    resourceProfile: string;
  };
  validationErrors: string[];
}

export interface UzSLReproducibilityDiff {
  experimentA: string;
  experimentB: string;
  identicalInputs: boolean;
  differences: Array<{
    field: string;
    valueA: unknown;
    valueB: unknown;
  }>;
}

export interface UzSLPipelineRunInput {
  experimentId: string;
  experimentVersion?: string;
  dataset: UzSLDatasetRegistryEntry;
  integrityManifest?: UzslDatasetIntegrityManifest | null;
  config: UzSLTrainingConfig;
  executionMode: UzSLExecutionMode;
  workerAvailable?: boolean;
  checkpointArtifact?: UzSLArtifactManifestEntry | null;
  evaluationReport?: UzSLEvaluationReport | null;
  candidateModel?: UzSLModelRegistryEntry | null;
  v6Context?: {
    architectureId: UzSLScalableArchitectureFamily;
    scalableManifest: UzSLScalableClassManifest;
    partitionStrategy: UzSLVocabularyPartitionStrategy;
    openSetConfig: UzSLOpenSetConfig;
  };
  createdAt?: string;
}

export interface UzSLPipelineRunResult {
  pipelineVersion: string;
  executionMode: UzSLExecutionMode;
  didTrainRealWeights: boolean;
  overallStatus: 'dry_run_validated' | 'completed_offline' | 'blocked' | 'failed';
  stages: UzSLPipelineStageResult[];
  resourceEstimate: UzSLResourceEstimate;
  experiment: UzSLExperimentRecord;
}
