import { UZSL_50_WORDS } from '../data/uzslBaselineVocabulary';
import { validateDatasetRegistryEntry, validateDatasetIntegrityBinding } from './uzslDatasetRegistry';
import { validateEvaluationReport } from './uzslEvaluation';
import { BASELINE_CHECKPOINT_SHA256 } from './uzslExpansionEngine';
import { hashCanonicalObject } from './uzslHash';
import { validateModelRegistryEntry } from './uzslModelRegistry';
import {
  getScalableArchitectureSpec,
  validateOpenSetConfig,
} from './uzslScalableArchitecture';
import { validateScalableClassManifest } from './uzslScalableClassManifest';
import { validateTrainingConfig } from './uzslTrainingConfig';
import {
  PIPELINE_STAGES,
  PIPELINE_VERSION,
  type UzSLArtifactManifestEntry,
  type UzSLExperimentRecord,
  type UzSLPipelineRunInput,
  type UzSLPipelineRunResult,
  type UzSLPipelineStage,
  type UzSLPipelineStageResult,
  type UzSLPipelineStageStatus,
  type UzSLResourceEstimate,
} from '../types/uzslTrainingPipelineV5';
import type { UzSLDatasetRegistryEntry } from '../types/uzslDatasetRegistry';
import type { UzSLTrainingConfig } from '../types/uzslTrainingConfig';

const BASELINE_IDS = UZSL_50_WORDS.map((w) => w.id);
const SHA256_RE = /^[a-f0-9]{64}$/i;

export function validateArtifactManifest(
  artifact: UzSLArtifactManifestEntry | null | undefined,
  expectedClassCount?: number
): string[] {
  const errors: string[] = [];
  if (!artifact) return ['Artifact manifest is missing'];
  if (!artifact.artifactId?.trim() || !artifact.pathOrRef?.trim()) {
    errors.push('artifactId and pathOrRef are required');
  }
  if (!artifact.format?.trim()) errors.push('format is required');
  if (!Number.isInteger(artifact.sizeBytes) || artifact.sizeBytes <= 0) {
    errors.push('sizeBytes must be a positive integer');
  }
  if (!artifact.sha256 || !SHA256_RE.test(artifact.sha256)) {
    errors.push('sha256 must be a 64-character hex digest');
  }
  if (
    expectedClassCount !== undefined &&
    artifact.kind === 'checkpoint' &&
    artifact.classCount !== expectedClassCount
  ) {
    errors.push(
      `Checkpoint classCount (${artifact.classCount ?? 'missing'}) does not match expected (${expectedClassCount})`
    );
  }
  if (artifact.compatibilityStatus === 'invalid') {
    errors.push('Artifact compatibilityStatus is invalid');
  }
  return errors;
}

export function estimateTrainingResources(
  dataset: UzSLDatasetRegistryEntry,
  config: UzSLTrainingConfig
): UzSLResourceEstimate {
  const samples = Math.max(0, dataset.sampleCount);
  const seq = config.sequenceLength;
  const dims = config.featureDimensions;
  // float32 tensor bytes = samples * 32 * 708 * 4
  const tensorBytes = samples * seq * dims * 4;
  const estimatedDatasetMemoryMb = Number((tensorBytes / (1024 * 1024)).toFixed(2));
  const estimatedModelMemoryMb = Number((12 + config.numClasses * 0.15).toFixed(2));
  const estimatedPeakRamMb = Number(
    (180 + estimatedDatasetMemoryMb * 2.5 + estimatedModelMemoryMb * 4 + config.batchSize * 2).toFixed(2)
  );
  const estimatedStorageMb = Number((estimatedDatasetMemoryMb * 1.5 + estimatedModelMemoryMb * 3 + 25).toFixed(2));

  const cpuCompatible = config.hardwareProfile !== 'gpu-offline' && samples <= 20000;
  const gpuRecommended = samples > 2500 || config.numClasses > 150 || config.maxEpochs > 100;

  return {
    isEstimate: true,
    hardwareProfile: config.hardwareProfile,
    datasetSamples: samples,
    numClasses: config.numClasses,
    sequenceLength: seq,
    featureDimensions: dims,
    estimatedDatasetMemoryMb,
    estimatedModelMemoryMb,
    estimatedPeakRamMb,
    estimatedStorageMb,
    cpuCompatible,
    gpuRecommended,
    local4GbTrainingAllowed: false,
    workloadNote:
      'Planning estimate only (not a measured runtime benchmark). Training must run on a dedicated offline worker, never on the 4 GB RAM local development laptop.',
  };
}

export function runTrainingPipeline(input: UzSLPipelineRunInput): UzSLPipelineRunResult {
  const stages: UzSLPipelineStageResult[] = [];
  const { dataset, config, executionMode } = input;
  const isDryRun = executionMode === 'dry_run';

  // 1. Dataset verification
  const dsErrors = validateDatasetRegistryEntry(dataset);
  if (!isDryRun && dataset.sampleCount === 0) {
    dsErrors.push('Real training execution requires dataset.sampleCount > 0');
  }
  if (input.integrityManifest) {
    dsErrors.push(...validateDatasetIntegrityBinding(dataset, input.integrityManifest));
  }
  stages.push({
    stage: 'dataset_verification',
    status: dsErrors.length === 0 ? 'passed' : 'failed',
    inputs: {
      datasetId: dataset.datasetId,
      datasetVersion: dataset.datasetVersion,
      integrityManifestSupplied: Boolean(input.integrityManifest),
    },
    outputs: {
      sampleCount: dataset.sampleCount,
      sha256: dataset.sha256,
      integrityManifestSha256: input.integrityManifest?.manifestSha256 ?? null,
    },
    errors: dsErrors,
    isSimulated: false,
  });

  // 2. Dataset manifest resolution
  const manifestErrors: string[] = [];
  if (!dataset.vocabularyManifestVersion?.trim()) {
    manifestErrors.push('vocabularyManifestVersion is missing');
  }
  if (!isDryRun && dataset.classManifest.length === 0) {
    manifestErrors.push('Dataset classManifest is empty');
  }
  stages.push({
    stage: 'dataset_manifest_resolution',
    status: manifestErrors.length === 0 ? 'passed' : 'failed',
    inputs: { vocabularyManifestVersion: dataset.vocabularyManifestVersion },
    outputs: { datasetClasses: dataset.classManifest.length },
    errors: manifestErrors,
    isSimulated: false,
  });

  // 3. Vocabulary & class-index verification
  const vocabErrors: string[] = [];
  if (config.classManifest.length < BASELINE_IDS.length) {
    vocabErrors.push('classManifest has fewer than 50 baseline classes');
  } else if (!BASELINE_IDS.every((id, idx) => config.classManifest[idx] === id)) {
    vocabErrors.push('classManifest does not preserve the exact 50 baseline class IDs and order');
  }
  stages.push({
    stage: 'vocabulary_class_index_verification',
    status: vocabErrors.length === 0 ? 'passed' : 'failed',
    inputs: { numClasses: config.numClasses },
    outputs: { baselinePrefixVerified: vocabErrors.length === 0 },
    errors: vocabErrors,
    isSimulated: false,
  });

  // 4. Feature schema verification
  const featureErrors: string[] = [];
  if (dataset.rawVectorSize !== 1662 || config.rawVectorSize !== 1662) {
    featureErrors.push('rawVectorSize must be 1662');
  }
  if (dataset.sequenceLength !== 32 || config.sequenceLength !== 32) {
    featureErrors.push('sequenceLength must be 32');
  }
  if (dataset.featureDimensions !== 708 || config.featureDimensions !== 708) {
    featureErrors.push('featureDimensions must be 708');
  }
  stages.push({
    stage: 'feature_schema_verification',
    status: featureErrors.length === 0 ? 'passed' : 'failed',
    inputs: {
      datasetSchema: dataset.featureSchemaVersion,
      configSchema: config.inputFeatureSchema,
    },
    outputs: { rawVectorSize: 1662, sequenceLength: 32, featureDimensions: 708 },
    errors: featureErrors,
    isSimulated: false,
  });

  // 5. Participant-separated split verification
  const splitErrors: string[] = [];
  if (config.splits.strategy !== 'participant_separated' || config.splits.allowParticipantLeakage !== false) {
    splitErrors.push('Participant-separated splitting with zero leakage is mandatory');
  }
  if (!isDryRun && (!dataset.participantSeparated || dataset.participantCount < 3)) {
    splitErrors.push('Offline training requires dataset.participantSeparated=true and participantCount >= 3');
  }
  stages.push({
    stage: 'participant_split_verification',
    status: splitErrors.length === 0 ? 'passed' : 'failed',
    inputs: {
      strategy: config.splits.strategy,
      participantCount: dataset.participantCount,
    },
    outputs: { participantLeakagePrevented: splitErrors.length === 0 },
    errors: splitErrors,
    isSimulated: false,
  });

  // 6. Training configuration & V6 architecture compatibility validation
  const cfgErrors = validateTrainingConfig(config);
  let v6ArchVersion = '6.0.0-spec';
  if (input.v6Context) {
    const spec = getScalableArchitectureSpec(input.v6Context.architectureId);
    if (!spec) {
      cfgErrors.push(`Unknown V6 architectureId: ${input.v6Context.architectureId}`);
    } else {
      v6ArchVersion = spec.version;
      if (spec.sequenceLength !== config.sequenceLength || spec.featureDimensions !== config.featureDimensions) {
        cfgErrors.push('V6 architecture feature schema mismatch');
      }
    }
    cfgErrors.push(...validateScalableClassManifest(input.v6Context.scalableManifest));
    cfgErrors.push(...validateOpenSetConfig(input.v6Context.openSetConfig));
  }
  stages.push({
    stage: 'training_config_validation',
    status: cfgErrors.length === 0 ? 'passed' : 'failed',
    inputs: {
      configId: config.configId,
      configVersion: config.configVersion,
      v6ArchitectureId: input.v6Context?.architectureId ?? null,
    },
    outputs: { valid: cfgErrors.length === 0 },
    errors: cfgErrors,
    isSimulated: false,
  });

  // 7. Resource estimation
  const resourceEstimate = estimateTrainingResources(dataset, config);
  stages.push({
    stage: 'resource_estimation',
    status: 'passed',
    inputs: { hardwareProfile: config.hardwareProfile, samples: dataset.sampleCount },
    outputs: {
      estimatedPeakRamMb: resourceEstimate.estimatedPeakRamMb,
      estimatedStorageMb: resourceEstimate.estimatedStorageMb,
      isEstimate: true,
    },
    errors: [],
    isSimulated: isDryRun,
  });

  const preflightFailed = stages.some((s) => s.status === 'failed');

  // 8. Training execution adapter
  let execStatus: UzSLPipelineStageStatus = 'blocked';
  const execErrors: string[] = [];
  // This browser planner has no trusted worker transport or access to checkpoint bytes.
  const didTrainRealWeights = false;

  if (preflightFailed) {
    execStatus = 'blocked';
    execErrors.push('Blocked by preflight validation failure(s).');
  } else if (executionMode === 'dry_run') {
    execStatus = 'skipped_dry_run';
  } else if (executionMode === 'future_remote_worker') {
    execStatus = 'blocked';
    execErrors.push('future_remote_worker is a documented extension point only; no remote service is configured.');
  } else if (executionMode === 'offline_worker') {
    if (!input.workerAvailable) {
      execStatus = 'blocked';
      execErrors.push('Offline worker unavailable or not configured.');
    } else if (!input.checkpointArtifact) {
      execStatus = 'failed';
      execErrors.push('Offline worker did not supply a checkpoint artifact.');
    } else {
      // Continue schema validation, but never turn supplied metadata into an execution receipt.
      execErrors.push('Offline execution cannot be verified from browser metadata. Use the Python trainer.');
    }
  }

  stages.push({
    stage: 'training_execution_adapter',
    status: execStatus,
    inputs: { executionMode, workerAvailable: Boolean(input.workerAvailable) },
    outputs: { didTrainRealWeights },
    errors: execErrors,
    isSimulated: isDryRun,
  });

  // 9. Checkpoint artifact validation
  let artifactStatus: UzSLPipelineStageStatus = isDryRun ? 'skipped_dry_run' : 'blocked';
  const artifactErrors: string[] = [];
  if (!preflightFailed && executionMode === 'offline_worker' && input.workerAvailable && input.checkpointArtifact) {
    artifactErrors.push(...validateArtifactManifest(input.checkpointArtifact, config.numClasses));
    artifactStatus = artifactErrors.length === 0 ? 'passed' : 'failed';
  }
  stages.push({
    stage: 'checkpoint_artifact_validation',
    status: artifactStatus,
    inputs: { artifactId: input.checkpointArtifact?.artifactId ?? null },
    outputs: { metadataValid: artifactStatus === 'passed', verified: false },
    errors: artifactErrors,
    isSimulated: isDryRun,
  });

  // 10. Evaluation
  let evalStatus: UzSLPipelineStageStatus = isDryRun ? 'skipped_dry_run' : 'blocked';
  const evalErrors: string[] = [];
  if (!isDryRun && artifactStatus === 'passed') {
    if (!input.evaluationReport) {
      evalStatus = 'failed';
      evalErrors.push('Held-out evaluation report is missing.');
    } else {
      evalErrors.push(
        ...validateEvaluationReport(input.evaluationReport, {
          expectedNumClasses: config.numClasses,
          requireHeldOutSplit: true,
        })
      );
      evalStatus = evalErrors.length === 0 ? 'passed' : 'failed';
    }
  }
  stages.push({
    stage: 'evaluation',
    status: evalStatus,
    inputs: { reportId: input.evaluationReport?.reportId ?? null },
    outputs: { metadataValid: evalStatus === 'passed', heldOutVerified: false },
    errors: evalErrors,
    isSimulated: isDryRun,
  });

  // 11. Experiment report generation
  const vocabularyManifestHash = hashCanonicalObject({
    version: config.vocabularyManifestVersion,
    classManifest: config.classManifest,
  });
  const trainingConfigHash = hashCanonicalObject(config);
  const reportGenStatus: UzSLPipelineStageStatus = preflightFailed ? 'failed' : 'passed';

  stages.push({
    stage: 'experiment_report_generation',
    status: reportGenStatus,
    inputs: { experimentId: input.experimentId },
    outputs: { vocabularyManifestHash, trainingConfigHash },
    errors: preflightFailed ? ['Report reflects preflight validation failures.'] : [],
    isSimulated: isDryRun,
  });

  // 12. Model registry integration
  let registryStatus: UzSLPipelineStageStatus = isDryRun ? 'skipped_dry_run' : 'blocked';
  const registryErrors: string[] = [];
  if (!isDryRun && evalStatus === 'passed') {
    if (!input.candidateModel) {
      registryStatus = 'blocked';
      registryErrors.push('No candidate model entry provided for registry integration.');
    } else {
      registryErrors.push(...validateModelRegistryEntry(input.candidateModel));
      registryStatus = registryErrors.length === 0 ? 'passed' : 'failed';
    }
  }
  stages.push({
    stage: 'model_registry_integration',
    status: registryStatus,
    inputs: { modelId: input.candidateModel?.modelId ?? null },
    outputs: { metadataValid: registryStatus === 'passed', registered: false },
    errors: registryErrors,
    isSimulated: isDryRun,
  });

  const stageStatuses = {} as Record<UzSLPipelineStage, UzSLPipelineStageStatus>;
  for (const s of stages) stageStatuses[s.stage] = s.status;

  const allErrors = stages.flatMap((s) => s.errors);
  const overallStatus: UzSLPipelineRunResult['overallStatus'] = preflightFailed ||
    stages.some((s) => s.status === 'failed')
    ? 'failed'
    : isDryRun
      ? 'dry_run_validated'
      : 'blocked';

  const artifactHashes: Record<string, string> = {};
  if (input.checkpointArtifact && artifactStatus === 'passed') {
    artifactHashes[input.checkpointArtifact.artifactId] = input.checkpointArtifact.sha256;
  }

  const experiment: UzSLExperimentRecord = {
    schema: 'signal.uzsl.experiment-record',
    schemaVersion: 1,
    pipelineVersion: PIPELINE_VERSION,
    experimentId: input.experimentId,
    experimentVersion: input.experimentVersion ?? '1.0.0',
    datasetVersion: dataset.datasetVersion,
    datasetSha256: dataset.sha256,
    vocabularyManifestHash,
    trainingConfigHash,
    architectureId: config.architectureId,
    featureSchemaVersion: config.inputFeatureSchema,
    classManifest: [...config.classManifest],
    randomSeed: config.randomSeed,
    executionMode,
    didTrainRealWeights,
    stageStatuses,
    artifactHashes,
    evaluationReportRef: input.evaluationReport?.reportId ?? null,
    resourceEstimate,
    createdAt: input.createdAt ?? '2026-12-09T00:00:00Z',
    finalized: false,
    provenance: {
      baselineManifestVersion: 'baseline-50-v1',
      baselineCheckpointSha256: BASELINE_CHECKPOINT_SHA256,
      requiresRealConsentedData: true,
    },
    ...(input.v6Context
      ? {
          v6Spec: {
            architectureId: input.v6Context.architectureId,
            architectureVersion: v6ArchVersion,
            classManifestVersion: input.v6Context.scalableManifest.manifestVersion,
            classManifestHash: input.v6Context.scalableManifest.manifestSha256,
            partitionStrategy: input.v6Context.partitionStrategy,
            openSetThresholdSource: input.v6Context.openSetConfig.thresholdSource,
            resourceProfile: config.hardwareProfile,
          },
        }
      : {}),
    validationErrors: allErrors,
  };

  return {
    pipelineVersion: PIPELINE_VERSION,
    executionMode,
    didTrainRealWeights,
    overallStatus,
    stages,
    resourceEstimate,
    experiment,
  };
}

export { PIPELINE_STAGES };
