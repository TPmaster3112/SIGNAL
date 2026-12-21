import type {
  UzSLArchitectureComparisonRow,
  UzSLOpenSetConfig,
  UzSLOpenSetRejectionResult,
  UzSLRejectionEvaluationReport,
  UzSLScalableArchitectureFamily,
  UzSLScalableArchitectureSpec,
  UzSLScalableClassManifest,
  UzSLScalableInferenceRequest,
  UzSLScalableInferenceResponse,
  UzSLScalingScenarioEstimate,
  UzSLScalingSimulationResult,
} from '../types/uzslScalableArchitectureV6';

export const SCALABLE_ARCHITECTURE_SPECS: UzSLScalableArchitectureSpec[] = [
  {
    architectureId: 'flat_classifier',
    version: '6.0.0-spec',
    family: 'flat_classifier',
    name: '1. Flat Multiclass Classifier',
    status: 'experimental_specification',
    implementationState: 'implemented_interface_awaiting_data',
    runtimeRoutingEnabled: false,
    inputFeatureSchema: 'mediapipe-holistic-1662-to-32x708-v1',
    sequenceLength: 32,
    featureDimensions: 708,
    rawVectorSize: 1662,
    manifestRequirements: 'Requires a single contiguous class manifest with 50-class baseline prefix.',
    outputRepresentation: 'Dense logit/softmax vector of length N (global class indices 0..N-1).',
    classIndexMappingPolicy: '1:1 direct mapping between output neuron index and manifest outputIndex.',
    unknownClassInterface: 'Softmax max-confidence + top1-top2 margin gate (uncalibrated default).',
    artifactRequirements: ['checkpoint (.pth/.onnx)', 'class_manifest.json', 'calibration_stats.json'],
    compatibilityRequirements: ['32-frame x 708-channel input', 'exact 50-class prefix'],
    resourceAssumptions: {
      baseEncoderRamMb: 42,
      perClassHeadKb: 4,
      perClassPrototypeKb: 0,
      baseStorageMb: 18,
    },
    limitations: [
      'Requires balanced multi-signer data across all N classes simultaneously.',
      'Softmax calibration degrades and full-head retraining is needed as N grows past 500.',
    ],
    prerequisites: ['Multi-signer dataset for all target classes', 'Held-out participant evaluation'],
  },
  {
    architectureId: 'hierarchical_classifier',
    version: '6.0.0-spec',
    family: 'hierarchical_classifier',
    name: '2. Hierarchical Classifier',
    status: 'experimental_specification',
    implementationState: 'implemented_interface_awaiting_data',
    runtimeRoutingEnabled: false,
    inputFeatureSchema: 'mediapipe-holistic-1662-to-32x708-v1',
    sequenceLength: 32,
    featureDimensions: 708,
    rawVectorSize: 1662,
    manifestRequirements: 'Requires sign-verified hierarchy partition (never spoken lexical similarity alone).',
    outputRepresentation: 'Coarse group probabilities + fine leaf probabilities within selected group.',
    classIndexMappingPolicy: 'Reversible partition reverseMapping from (shardId, localIndex) -> globalIndex.',
    unknownClassInterface: 'Dual-stage rejection at both coarse root and fine leaf thresholds.',
    artifactRequirements: ['shared_encoder.onnx', 'coarse_head.onnx', 'leaf_heads/', 'partition_map.json'],
    compatibilityRequirements: ['Complete verified hierarchy partition', '32x708 input contract'],
    resourceAssumptions: {
      baseEncoderRamMb: 55,
      perClassHeadKb: 6,
      perClassPrototypeKb: 0,
      baseStorageMb: 28,
    },
    limitations: [
      'Root-level misclassifications cannot be recovered by leaf heads.',
      'Requires sign-language-verified hierarchy metadata (currently incomplete).',
    ],
    prerequisites: ['Sign-verified hierarchical grouping', 'Multi-signer data per branch'],
  },
  {
    architectureId: 'embedding_retrieval',
    version: '6.0.0-spec',
    family: 'embedding_retrieval',
    name: '3. Embedding-Based Retrieval',
    status: 'experimental_specification',
    implementationState: 'implemented_interface_awaiting_data',
    runtimeRoutingEnabled: false,
    inputFeatureSchema: 'mediapipe-holistic-1662-to-32x708-v1',
    sequenceLength: 32,
    featureDimensions: 708,
    rawVectorSize: 1662,
    manifestRequirements: 'Supports incremental class enrollment via class prototype vectors.',
    outputRepresentation: 'L2-normalized sequence embedding compared against class prototype bank.',
    classIndexMappingPolicy: 'Prototype row index mapped to manifest classId & global outputIndex.',
    unknownClassInterface: 'Cosine similarity threshold + nearest-neighbor margin gate.',
    artifactRequirements: ['sequence_encoder.onnx', 'class_prototypes.f32', 'class_manifest.json'],
    compatibilityRequirements: ['32x708 input contract', 'prototype dimension match'],
    resourceAssumptions: {
      baseEncoderRamMb: 48,
      perClassHeadKb: 0,
      perClassPrototypeKb: 2,
      baseStorageMb: 22,
    },
    limitations: [
      'Requires large diverse multi-signer training corpus to learn discriminative embeddings.',
      'Visually similar signs can cluster closely without fine-grained reranking.',
    ],
    prerequisites: ['Large multi-signer metric-learning corpus', 'Open-set OOD calibration set'],
  },
  {
    architectureId: 'hybrid_hierarchical_embedding',
    version: '6.0.0-spec',
    family: 'hybrid_hierarchical_embedding',
    name: '4. Hybrid Hierarchical + Embedding Architecture',
    status: 'experimental_specification',
    implementationState: 'implemented_interface_awaiting_data',
    runtimeRoutingEnabled: false,
    inputFeatureSchema: 'mediapipe-holistic-1662-to-32x708-v1',
    sequenceLength: 32,
    featureDimensions: 708,
    rawVectorSize: 1662,
    manifestRequirements: 'Preserves 50-class core + sharded/category prototype packs.',
    outputRepresentation: 'Coarse/shard routing scores + fine cosine prototype retrieval + reranker margin.',
    classIndexMappingPolicy: 'Reversible shard-to-global classIndex table preserving 0..49 baseline.',
    unknownClassInterface: 'Combined shard OOD gate + prototype distance + margin verification.',
    artifactRequirements: ['core_encoder.onnx', 'shard_routers/', 'prototype_index/', 'manifest.json'],
    compatibilityRequirements: ['32x708 input contract', '50-class prefix', 'calibrated thresholds'],
    resourceAssumptions: {
      baseEncoderRamMb: 62,
      perClassHeadKb: 3,
      perClassPrototypeKb: 2,
      baseStorageMb: 34,
    },
    limitations: [
      'Highest orchestration and calibration complexity among the four families.',
      'Must be benchmarked against flat and retrieval baselines on real held-out signers.',
    ],
    prerequisites: ['Large multi-signer corpus', 'Cross-pack ambiguity evaluation'],
  },
];

export function getScalableArchitectureSpec(
  family: UzSLScalableArchitectureFamily
): UzSLScalableArchitectureSpec | undefined {
  return SCALABLE_ARCHITECTURE_SPECS.find((s) => s.architectureId === family);
}

export function createDefaultOpenSetConfig(): UzSLOpenSetConfig {
  return {
    schema: 'signal.uzsl.open-set-config',
    schemaVersion: 1,
    productionConnected: false,
    isThresholdCalibrated: false,
    thresholdSource: 'proposed_default_uncalibrated',
    proposedConfidenceThreshold: 0.75,
    proposedMarginThreshold: 0.15,
    calibrationNote:
      'Proposed uncalibrated default only. Must not be treated as a calibrated or validated UzSL rejection threshold without held-out open-set evaluation data.',
  };
}

export function validateOpenSetConfig(config: unknown): string[] {
  const errors: string[] = [];
  if (!config || typeof config !== 'object') return ['Open-set config must be an object'];
  const c = config as Partial<UzSLOpenSetConfig>;
  if (c.schema !== 'signal.uzsl.open-set-config' || c.schemaVersion !== 1) {
    errors.push('Unsupported open-set config schema/version');
  }
  if ((c.productionConnected as unknown) !== false) {
    errors.push('Experimental open-set config must keep productionConnected=false');
  }
  if (
    typeof c.proposedConfidenceThreshold !== 'number' ||
    c.proposedConfidenceThreshold <= 0 ||
    c.proposedConfidenceThreshold >= 1
  ) {
    errors.push('proposedConfidenceThreshold must be in (0, 1)');
  }
  if (
    typeof c.proposedMarginThreshold !== 'number' ||
    c.proposedMarginThreshold < 0 ||
    c.proposedMarginThreshold >= 1
  ) {
    errors.push('proposedMarginThreshold must be in [0, 1)');
  }
  return errors;
}

export function evaluateOpenSetPrediction(
  candidates: Array<{ classId: string; score: number }>,
  config: UzSLOpenSetConfig
): UzSLOpenSetRejectionResult {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const top1 = sorted[0];
  const top2 = sorted[1];
  if (!top1) {
    return {
      accepted: false,
      predictedClassId: null,
      confidence: 0,
      margin: 0,
      rejectedAsUnknown: true,
      rejectionReason: 'No candidate scores supplied',
      isThresholdCalibrated: false,
    };
  }
  const margin = top2 ? Number((top1.score - top2.score).toFixed(4)) : top1.score;
  const failsConfidence = top1.score < config.proposedConfidenceThreshold;
  const failsMargin = margin < config.proposedMarginThreshold;

  if (failsConfidence || failsMargin) {
    return {
      accepted: false,
      predictedClassId: null,
      confidence: top1.score,
      margin,
      rejectedAsUnknown: true,
      rejectionReason: failsConfidence
        ? `Confidence ${top1.score.toFixed(3)} < proposed uncalibrated threshold ${config.proposedConfidenceThreshold}`
        : `Margin ${margin.toFixed(3)} < proposed uncalibrated margin ${config.proposedMarginThreshold}`,
      isThresholdCalibrated: false,
    };
  }

  return {
    accepted: true,
    predictedClassId: top1.classId,
    confidence: top1.score,
    margin,
    rejectedAsUnknown: false,
    rejectionReason: null,
    isThresholdCalibrated: false,
  };
}

export function createEmptyRejectionEvaluationReport(): UzSLRejectionEvaluationReport {
  return {
    schema: 'signal.uzsl.rejection-evaluation',
    schemaVersion: 1,
    hasRealHeldOutData: false,
    unknownRejectionRate: null,
    falseAcceptRate: null,
    perClassConfidenceStats: {},
    note: 'No held-out open-set UzSL evaluation recordings exist in this checkout. Metrics remain null until measured.',
  };
}

export function validateScalableInferenceRequest(
  req: UzSLScalableInferenceRequest,
  manifest: UzSLScalableClassManifest
): string[] {
  const errors: string[] = [];
  if (!getScalableArchitectureSpec(req.architectureId)) {
    errors.push(`Unknown scalable architectureId: ${req.architectureId}`);
  }
  if (req.manifestVersion !== manifest.manifestVersion) {
    errors.push(`Manifest version mismatch: ${req.manifestVersion} !== ${manifest.manifestVersion}`);
  }
  if (!Array.isArray(req.inputSequence) || req.inputSequence.length !== 32) {
    errors.push('inputSequence must contain exactly 32 frames');
  } else if (
    req.inputSequence.some(
      (frame) => !Array.isArray(frame) || frame.length !== 708 || !frame.every(Number.isFinite)
    )
  ) {
    errors.push('Every frame in inputSequence must contain 708 finite numbers');
  }
  if (req.rawLandmarkVectorLength !== undefined && req.rawLandmarkVectorLength !== 1662) {
    errors.push('rawLandmarkVectorLength must be 1662');
  }
  return errors;
}

export function runExperimentalInferenceStub(
  req: UzSLScalableInferenceRequest,
  manifest: UzSLScalableClassManifest
): UzSLScalableInferenceResponse {
  const errors = validateScalableInferenceRequest(req, manifest);
  const scoreNormalization =
    req.architectureId === 'embedding_retrieval'
      ? 'cosine_similarity'
      : req.architectureId === 'hybrid_hierarchical_embedding'
        ? 'calibrated_margin'
        : 'softmax';

  return {
    requestId: req.requestId,
    productionConnected: false,
    runtimeRoutingEnabled: false,
    architectureId: req.architectureId,
    scoreNormalization,
    topCandidates: [],
    openSetDecision: {
      accepted: false,
      predictedClassId: null,
      confidence: 0,
      margin: 0,
      rejectedAsUnknown: true,
      rejectionReason: errors.length
        ? `Validation failed: ${errors.join('; ')}`
        : 'Experimental inference interface only; no trained scalable weights loaded.',
      isThresholdCalibrated: false,
    },
    provenance: {
      manifestVersion: manifest.manifestVersion,
      featureSchema: 'mediapipe-holistic-1662-to-32x708-v1',
      experimentalOnly: true,
    },
    errors,
  };
}

export const DEFAULT_SCALING_COUNTS = [50, 100, 250, 500, 1000, 2000] as const;

export function simulateArchitectureScaling(
  family: UzSLScalableArchitectureFamily,
  targetCounts: readonly number[] = DEFAULT_SCALING_COUNTS,
  hardwareProfile: '4gb-ram-cpu-planning' | 'standard-offline-worker' = '4gb-ram-cpu-planning'
): UzSLScalingSimulationResult {
  const spec = getScalableArchitectureSpec(family) || SCALABLE_ARCHITECTURE_SPECS[0];
  const ramCeilingMb = hardwareProfile === '4gb-ram-cpu-planning' ? 350 : 2048;

  const scenarios: UzSLScalingScenarioEstimate[] = targetCounts.map((n) => {
    const headMb = (n * spec.resourceAssumptions.perClassHeadKb) / 1024;
    const protoMb = (n * spec.resourceAssumptions.perClassPrototypeKb) / 1024;
    const estimatedRamMb = Number((spec.resourceAssumptions.baseEncoderRamMb + headMb + protoMb).toFixed(2));
    const estimatedStorageMb = Number((spec.resourceAssumptions.baseStorageMb + (headMb + protoMb) * 1.5).toFixed(2));
    const computeMultiplier =
      family === 'flat_classifier'
        ? 1 + n * 0.002
        : family === 'hierarchical_classifier'
          ? 1.2 + Math.sqrt(n) * 0.05
          : family === 'embedding_retrieval'
            ? 1.1 + n * 0.0012
            : 1.3 + Math.sqrt(n) * 0.06;

    return {
      targetClasses: n,
      isTheoreticalEstimate: true,
      estimatedRamMb,
      estimatedStorageMb,
      estimatedRelativeComputeUnits: Number(computeMultiplier.toFixed(2)),
      fits4GbRamPlanningProfile: estimatedRamMb <= ramCeilingMb,
      assumptions: `baseEncoder=${spec.resourceAssumptions.baseEncoderRamMb}MB, head=${spec.resourceAssumptions.perClassHeadKb}KB/class, proto=${spec.resourceAssumptions.perClassPrototypeKb}KB/class`,
    };
  });

  return {
    architectureId: family,
    hardwareProfile,
    isTheoreticalEstimate: true,
    scenarios,
  };
}

export function compareScalableArchitectures(): UzSLArchitectureComparisonRow[] {
  return SCALABLE_ARCHITECTURE_SPECS.map((spec) => {
    const sim1000 = simulateArchitectureScaling(spec.architectureId, [1000]).scenarios[0];
    return {
      architectureId: spec.architectureId,
      name: spec.name,
      supportedClassesRange:
        spec.architectureId === 'flat_classifier'
          ? '50–500 (soft ceiling)'
          : spec.architectureId === 'hierarchical_classifier'
            ? '250–2,000+'
            : '250–5,000+',
      artifactRequirements: spec.artifactRequirements.join(', '),
      estimatedMemoryAt1000ClassesMb: sim1000.estimatedRamMb,
      estimatedComputeNote: `~${sim1000.estimatedRelativeComputeUnits}x relative units at 1,000 classes (estimate)`,
      inferenceComplexity:
        spec.architectureId === 'flat_classifier'
          ? 'O(N) linear head'
          : spec.architectureId === 'hierarchical_classifier'
            ? 'O(K + N/K) two-stage'
            : spec.architectureId === 'embedding_retrieval'
              ? 'O(D * N) cosine lookup'
              : 'O(K + D * N/K) shard + retrieval',
      vocabularyUpdateComplexity:
        spec.architectureId === 'flat_classifier'
          ? 'High (head + calibration retrain)'
          : spec.architectureId === 'hierarchical_classifier'
            ? 'Medium (subtree retrain)'
            : 'Low (enroll new prototypes)',
      unknownClassSupport: spec.unknownClassInterface,
      operationalComplexity:
        spec.architectureId === 'flat_classifier'
          ? 'Low'
          : spec.architectureId === 'hybrid_hierarchical_embedding'
            ? 'High'
            : 'Medium',
      dataRequirements: spec.prerequisites[0] || 'Multi-signer dataset',
      v5PipelineCompatible: true,
      isTheoreticalEstimate: true,
    };
  });
}
