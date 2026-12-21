export type UzSLModelLifecycleStatus =
  | 'experimental'
  | 'trained'
  | 'evaluated'
  | 'approved'
  | 'archived';

export type UzSLEvaluationSplitType =
  | 'train'
  | 'validation'
  | 'held_out_test'
  | 'cross_participant';

export interface UzSLPerClassMetric {
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export interface UzSLEvaluationReport {
  schema: 'signal.uzsl.evaluation-report';
  schemaVersion: 1;
  reportId: string;
  modelId: string;
  modelVersion: string;
  datasetVersion: string;
  splitType: UzSLEvaluationSplitType;
  participantSeparated: boolean;
  accuracy: number;
  macroPrecision: number;
  macroRecall: number;
  macroF1: number;
  unknownRejectionRate: number;
  perClassMetrics: Record<string, UzSLPerClassMetric>;
  confusionMatrix: number[][];
  evaluatedAt: string;
}

export interface UzSLModelRegistryEntry {
  modelId: string;
  modelVersion: string;
  parentModelId: string | null;
  architecture: string;
  datasetVersion: string;
  trainingConfigId: string;
  classManifest: string[];
  numClasses: number;
  inputFeatureSchema: 'mediapipe-holistic-1662-to-32x708-v1';
  sequenceLength: 32;
  checkpointSha256: string;
  evaluationReport: UzSLEvaluationReport | null;
  compatibilityStatus: 'compatible' | 'incompatible' | 'unverified';
  approvalStatus: UzSLModelLifecycleStatus;
  isImmutableBaseline: boolean;
  createdAt: string;
}
