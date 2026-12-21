export type UzSLScalableArchitectureFamily =
  | 'flat_classifier'
  | 'hierarchical_classifier'
  | 'embedding_retrieval'
  | 'hybrid_hierarchical_embedding';

export type UzSLScalableApprovalStatus =
  | 'baseline_trained'
  | 'validated_trainable'
  | 'linguistically_reviewed'
  | 'expansion_candidate'
  | 'dictionary_only';

export interface UzSLScalableClassEntry {
  classId: string;
  outputIndex: number;
  approvalStatus: UzSLScalableApprovalStatus;
  trainable: boolean;
  sourceManifestVersion: string;
  category?: string;
}

export interface UzSLScalableClassManifest {
  schema: 'signal.uzsl.scalable-class-manifest';
  schemaVersion: 1;
  manifestVersion: string;
  dataVersion: string;
  baselinePrefixCount: 50;
  manifestSha256: string;
  classes: UzSLScalableClassEntry[];
}

export interface UzSLManifestComparisonReport {
  baseVersion: string;
  targetVersion: string;
  addedClassIds: string[];
  removedClassIds: string[];
  indexShifts: Array<{ classId: string; fromIndex: number; toIndex: number }>;
  approvalChanges: Array<{ classId: string; from: UzSLScalableApprovalStatus; to: UzSLScalableApprovalStatus }>;
  isCompatibleWithBaselinePrefix: boolean;
}

export type UzSLVocabularyPartitionStrategy =
  | 'flat'
  | 'category'
  | 'hierarchical'
  | 'sharded';

export interface UzSLVocabularyShard {
  shardId: string;
  label: string;
  classIds: string[];
  globalIndices: number[];
}

export interface UzSLVocabularyPartition {
  strategy: UzSLVocabularyPartitionStrategy;
  partitionId: string;
  version: string;
  isComplete: boolean;
  incompleteReasons: string[];
  shards: UzSLVocabularyShard[];
  reverseMapping: Record<string, { shardId: string; localIndex: number; globalIndex: number }>;
}

export interface UzSLOpenSetConfig {
  schema: 'signal.uzsl.open-set-config';
  schemaVersion: 1;
  productionConnected: false;
  isThresholdCalibrated: false;
  thresholdSource: 'proposed_default_uncalibrated';
  proposedConfidenceThreshold: number;
  proposedMarginThreshold: number;
  calibrationNote: string;
}

export interface UzSLOpenSetRejectionResult {
  accepted: boolean;
  predictedClassId: string | null;
  confidence: number;
  margin: number;
  rejectedAsUnknown: boolean;
  rejectionReason: string | null;
  isThresholdCalibrated: false;
}

export interface UzSLRejectionEvaluationReport {
  schema: 'signal.uzsl.rejection-evaluation';
  schemaVersion: 1;
  hasRealHeldOutData: boolean;
  unknownRejectionRate: number | null;
  falseAcceptRate: number | null;
  perClassConfidenceStats: Record<string, { mean: number; min: number; max: number }>;
  note: string;
}

export interface UzSLScalableArchitectureSpec {
  architectureId: UzSLScalableArchitectureFamily;
  version: string;
  family: UzSLScalableArchitectureFamily;
  name: string;
  status: 'experimental_specification';
  implementationState: 'implemented_interface_awaiting_data';
  runtimeRoutingEnabled: false;
  inputFeatureSchema: 'mediapipe-holistic-1662-to-32x708-v1';
  sequenceLength: 32;
  featureDimensions: 708;
  rawVectorSize: 1662;
  manifestRequirements: string;
  outputRepresentation: string;
  classIndexMappingPolicy: string;
  unknownClassInterface: string;
  artifactRequirements: string[];
  compatibilityRequirements: string[];
  resourceAssumptions: {
    baseEncoderRamMb: number;
    perClassHeadKb: number;
    perClassPrototypeKb: number;
    baseStorageMb: number;
  };
  limitations: string[];
  prerequisites: string[];
}

export interface UzSLScalableInferenceRequest {
  requestId: string;
  architectureId: UzSLScalableArchitectureFamily;
  manifestVersion: string;
  inputSequence: number[][]; // 32 x 708
  rawLandmarkVectorLength?: 1662;
}

export interface UzSLScalableInferenceResponse {
  requestId: string;
  productionConnected: false;
  runtimeRoutingEnabled: false;
  architectureId: UzSLScalableArchitectureFamily;
  scoreNormalization: 'softmax' | 'cosine_similarity' | 'calibrated_margin';
  topCandidates: Array<{ classId: string; globalIndex: number; score: number }>;
  openSetDecision: UzSLOpenSetRejectionResult;
  provenance: {
    manifestVersion: string;
    featureSchema: 'mediapipe-holistic-1662-to-32x708-v1';
    experimentalOnly: true;
  };
  errors: string[];
}

export interface UzSLArchitectureComparisonRow {
  architectureId: UzSLScalableArchitectureFamily;
  name: string;
  supportedClassesRange: string;
  artifactRequirements: string;
  estimatedMemoryAt1000ClassesMb: number;
  estimatedComputeNote: string;
  inferenceComplexity: string;
  vocabularyUpdateComplexity: string;
  unknownClassSupport: string;
  operationalComplexity: 'Low' | 'Medium' | 'High';
  dataRequirements: string;
  v5PipelineCompatible: boolean;
  isTheoreticalEstimate: true;
}

export interface UzSLScalingScenarioEstimate {
  targetClasses: number;
  isTheoreticalEstimate: true;
  estimatedRamMb: number;
  estimatedStorageMb: number;
  estimatedRelativeComputeUnits: number;
  fits4GbRamPlanningProfile: boolean;
  assumptions: string;
}

export interface UzSLScalingSimulationResult {
  architectureId: UzSLScalableArchitectureFamily;
  hardwareProfile: '4gb-ram-cpu-planning' | 'standard-offline-worker';
  isTheoreticalEstimate: true;
  scenarios: UzSLScalingScenarioEstimate[];
}
