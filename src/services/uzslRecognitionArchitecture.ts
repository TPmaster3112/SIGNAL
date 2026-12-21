import { BASELINE_CHECKPOINT_SHA256 } from './uzslExpansionEngine';

export type UzSLArchitectureFamily =
  | 'single_multiclass'
  | 'hierarchical'
  | 'category_specialists'
  | 'coarse_to_fine'
  | 'hybrid_general_specialist';

export interface UzSLArchitectureOptionSpec {
  id: UzSLArchitectureFamily;
  name: string;
  modelFamily: string;
  supportedManifestSchema: 'signal.uzsl.class-manifest';
  inputDimensions: {
    rawLandmarks: 1662;
    sequenceFrames: 32;
    featureChannels: 708;
  };
  confidenceThresholdDefault: number;
  fallbackBehavior: string;
  evaluationStatus: 'production_baseline' | 'specification_only';
  advantages: string[];
  disadvantages: string[];
  inferenceCost: string;
  memoryFootprint: string;
  datasetRequirements: string;
  expansionDifficulty: string;
  falsePositiveRisk: string;
  compatibility32x708: string;
  cpuSuitability: 'High' | 'Medium' | 'Low';
}

export interface UzSLRecognitionArchitectureSpec {
  schema: 'signal.uzsl.recognition-architecture';
  schemaVersion: 1;
  dataVersion: string;
  baselineManifestVersion: 'baseline-50-v1';
  sourceVocabularyVersion: string;
  productionBaseline: {
    modelVersion: 'baseline-50-v1';
    classCount: 50;
    checkpointSha256: string;
    sequenceFrames: 32;
    featureChannels: 708;
    rawLandmarkValues: 1662;
    runtimeRoutingEnabled: false;
  };
  categoryRoutingPolicy: 'disabled_in_production';
  options: UzSLArchitectureOptionSpec[];
}

export const RECOGNITION_ARCHITECTURE_OPTIONS: UzSLArchitectureOptionSpec[] = [
  {
    id: 'single_multiclass',
    name: '1. Single Larger Multiclass Model',
    modelFamily: 'Temporal Conv/BiGRU/Transformer Classifier',
    supportedManifestSchema: 'signal.uzsl.class-manifest',
    inputDimensions: { rawLandmarks: 1662, sequenceFrames: 32, featureChannels: 708 },
    confidenceThresholdDefault: 0.72,
    fallbackBehavior: 'Emit unknown/no-match below threshold; never guess.',
    evaluationStatus: 'specification_only',
    advantages: [
      'Single forward pass and unified softmax calibration across all classes.',
      'Directly compatible with existing 32x708 preprocessing and WebSocket protocol.',
    ],
    disadvantages: [
      'Requires balanced multi-signer data across all classes simultaneously.',
      'Full retraining needed when adding large vocabulary batches; softmax dilution at 1,000+ classes.',
    ],
    inferenceCost: 'Low-Medium (single pass, linear in output head size)',
    memoryFootprint: 'Low (~10–40 MB CPU weights)',
    datasetRequirements: 'High: balanced recordings across legacy 50 + all new classes',
    expansionDifficulty: 'Medium (requires full or head+backbone retraining)',
    falsePositiveRisk: 'High at >500 classes without strong negative/transition rejection',
    compatibility32x708: '100% compatible with current 32x708 pipeline',
    cpuSuitability: 'High',
  },
  {
    id: 'hierarchical',
    name: '2. Hierarchical Classification',
    modelFamily: 'Coarse Semantic/Phonological Root -> Leaf Classifiers',
    supportedManifestSchema: 'signal.uzsl.class-manifest',
    inputDimensions: { rawLandmarks: 1662, sequenceFrames: 32, featureChannels: 708 },
    confidenceThresholdDefault: 0.75,
    fallbackBehavior: 'If parent or leaf confidence is low, fall back to unknown.',
    evaluationStatus: 'specification_only',
    advantages: [
      'Reduces per-step decision branching at 500–2,000+ classes.',
      'Allows localized updates to sub-trees without retraining unrelated branches.',
    ],
    disadvantages: [
      'Parent-stage misclassification cannot be recovered by leaf classifiers.',
      'Spoken semantic hierarchy does not always match UzSL visual/phonological similarity.',
    ],
    inferenceCost: 'Medium (2+ sequential classifier evaluations)',
    memoryFootprint: 'Medium (multiple small heads or sub-models)',
    datasetRequirements: 'High: requires both fine labels and verified sign-level groupings',
    expansionDifficulty: 'Medium (must assign new classes to validated hierarchy nodes)',
    falsePositiveRisk: 'Medium (compounded parent + leaf threshold tuning)',
    compatibility32x708: 'Compatible (shared 32x708 encoder possible)',
    cpuSuitability: 'Medium',
  },
  {
    id: 'category_specialists',
    name: '3. Category-Specific Specialist Models',
    modelFamily: 'Domain-Scoped Classifiers (e.g., Health, Family, Transport)',
    supportedManifestSchema: 'signal.uzsl.class-manifest',
    inputDimensions: { rawLandmarks: 1662, sequenceFrames: 32, featureChannels: 708 },
    confidenceThresholdDefault: 0.78,
    fallbackBehavior: 'Active only when user or context selects a domain; otherwise baseline-50.',
    evaluationStatus: 'specification_only',
    advantages: [
      'Each specialist stays small (20–80 classes) and accurate on low-RAM CPUs.',
      'Independent dataset collection and release cadence per domain.',
    ],
    disadvantages: [
      'Cannot recognize out-of-domain signs unless paired with a router.',
      'High false-positive risk if run on unconstrained general signing without OOD rejection.',
    ],
    inferenceCost: 'Low per active specialist; high if running many specialists in parallel',
    memoryFootprint: 'Low per specialist; scales linearly if all loaded in RAM',
    datasetRequirements: 'Medium per domain (can collect one domain at a time)',
    expansionDifficulty: 'Low within a domain; requires domain-specific negative samples',
    falsePositiveRisk: 'High on open-vocabulary streams without strong OOD gate',
    compatibility32x708: '100% compatible with current 32x708 preprocessing',
    cpuSuitability: 'High',
  },
  {
    id: 'coarse_to_fine',
    name: '4. Coarse-to-Fine Recognition',
    modelFamily: 'Shared Landmark Encoder + Top-K Candidate Reranker',
    supportedManifestSchema: 'signal.uzsl.class-manifest',
    inputDimensions: { rawLandmarks: 1662, sequenceFrames: 32, featureChannels: 708 },
    confidenceThresholdDefault: 0.76,
    fallbackBehavior: 'Reject if top-1 margin over top-2 or prototype distance fails gate.',
    evaluationStatus: 'specification_only',
    advantages: [
      'Scales to thousands of classes via metric/prototype retrieval + fine verification.',
      'Explicitly separates visually confusable sign pairs in stage 2.',
    ],
    disadvantages: [
      'Requires representation learning trained on large multi-signer UzSL corpora.',
      'More complex calibration and latency budgeting on Celeron-class CPUs.',
    ],
    inferenceCost: 'Medium (encoder + ANN/prototype lookup + fine reranker)',
    memoryFootprint: 'Medium (encoder + class prototype index)',
    datasetRequirements: 'Very High: needs diverse signers to learn generalizable embeddings',
    expansionDifficulty: 'Low once encoder is mature (enroll new prototypes + fine-tune)',
    falsePositiveRisk: 'Low-Medium with calibrated margin + OOD threshold',
    compatibility32x708: 'Compatible with 32x708 input tensor',
    cpuSuitability: 'Medium',
  },
  {
    id: 'hybrid_general_specialist',
    name: '5. Hybrid General + Specialist Architecture',
    modelFamily: 'Protected 50-Class General Core + Opt-In Domain Specialists',
    supportedManifestSchema: 'signal.uzsl.class-manifest',
    inputDimensions: { rawLandmarks: 1662, sequenceFrames: 32, featureChannels: 708 },
    confidenceThresholdDefault: 0.75,
    fallbackBehavior: 'Always preserve baseline-50 fallback; experimental packs remain opt-in.',
    evaluationStatus: 'specification_only',
    advantages: [
      'Zero regression risk to the protected 50-class production baseline.',
      'Supports incremental domain releases (e.g., Health Pack, Education Pack) as data arrives.',
    ],
    disadvantages: [
      'Requires careful UI/protocol versioning when opt-in packs are enabled.',
      'Cross-pack ambiguity must be evaluated before merging into a unified model.',
    ],
    inferenceCost: 'Low (baseline-50 + at most one active specialist)',
    memoryFootprint: 'Low-Medium (fits comfortably within 4 GB RAM)',
    datasetRequirements: 'Incremental: collect per pack while keeping baseline intact',
    expansionDifficulty: 'Low-Medium (incremental manifest releases)',
    falsePositiveRisk: 'Low when specialist packs are explicitly scoped and calibrated',
    compatibility32x708: '100% compatible with current 32x708 preprocessing',
    cpuSuitability: 'High',
  },
];

export function exportRecognitionArchitectureSpec(
  dataVersion = 'v3.0.0',
  sourceVocabularyVersion = 'v1.410'
): UzSLRecognitionArchitectureSpec {
  return {
    schema: 'signal.uzsl.recognition-architecture',
    schemaVersion: 1,
    dataVersion,
    baselineManifestVersion: 'baseline-50-v1',
    sourceVocabularyVersion,
    productionBaseline: {
      modelVersion: 'baseline-50-v1',
      classCount: 50,
      checkpointSha256: BASELINE_CHECKPOINT_SHA256,
      sequenceFrames: 32,
      featureChannels: 708,
      rawLandmarkValues: 1662,
      runtimeRoutingEnabled: false,
    },
    categoryRoutingPolicy: 'disabled_in_production',
    options: RECOGNITION_ARCHITECTURE_OPTIONS,
  };
}
