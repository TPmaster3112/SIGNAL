const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function loadTypeScript(filename, cache = new Map()) {
  const resolved = path.resolve(filename);
  if (cache.has(resolved)) return cache.get(resolved).exports;
  const source = fs.readFileSync(resolved, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      resolveJsonModule: true,
      esModuleInterop: true,
    },
  }).outputText;
  const loaded = { exports: {} };
  cache.set(resolved, loaded);
  const localRequire = (specifier) => {
    if (specifier.startsWith('.')) {
      const base = path.resolve(path.dirname(resolved), specifier);
      if (fs.existsSync(base) && fs.statSync(base).isFile()) {
        if (base.endsWith('.json')) return JSON.parse(fs.readFileSync(base, 'utf8'));
        return require(base);
      }
      if (fs.existsSync(`${base}.ts`)) return loadTypeScript(`${base}.ts`, cache);
      if (fs.existsSync(`${base}.json`)) return JSON.parse(fs.readFileSync(`${base}.json`, 'utf8'));
    }
    return require(specifier);
  };
  new Function('exports', 'require', 'module', compiled)(loaded.exports, localRequire, loaded);
  return loaded.exports;
}

const root = path.join(__dirname, '..');
const cache = new Map();
const datasetReg = loadTypeScript(path.join(root, 'src', 'services', 'uzslDatasetRegistry.ts'), cache);
const trainCfg = loadTypeScript(path.join(root, 'src', 'services', 'uzslTrainingConfig.ts'), cache);
const modelReg = loadTypeScript(path.join(root, 'src', 'services', 'uzslModelRegistry.ts'), cache);
const pipeline = loadTypeScript(path.join(root, 'src', 'services', 'uzslTrainingPipeline.ts'), cache);
const expReg = loadTypeScript(path.join(root, 'src', 'services', 'uzslExperimentRegistry.ts'), cache);

test('V5 pipeline runs 12 stages in dry_run mode without claiming trained weights', () => {
  const dataset = datasetReg.INITIAL_DATASET_REGISTRY[0];
  const config = trainCfg.TRAINING_PRESETS[0];

  const result = pipeline.runTrainingPipeline({
    experimentId: 'synth-dryrun-1',
    dataset,
    config,
    executionMode: 'dry_run',
  });

  assert.equal(result.stages.length, 12);
  assert.equal(result.overallStatus, 'dry_run_validated');
  assert.equal(result.didTrainRealWeights, false);
  assert.equal(result.experiment.stageStatuses.training_execution_adapter, 'skipped_dry_run');
  assert.equal(result.experiment.stageStatuses.checkpoint_artifact_validation, 'skipped_dry_run');
  assert.equal(result.experiment.stageStatuses.evaluation, 'skipped_dry_run');
  assert.equal(result.resourceEstimate.isEstimate, true);
  assert.equal(result.resourceEstimate.local4GbTrainingAllowed, false);
});

test('V5 pipeline blocks missing offline_worker and future_remote_worker extension point', () => {
  const synthDataset = {
    ...datasetReg.INITIAL_DATASET_REGISTRY[0],
    datasetVersion: '0.0.1-synthetic-test',
    classManifest: trainCfg.TRAINING_PRESETS[0].classManifest,
    sampleCount: 150,
    participantCount: 4,
    participantSeparated: true,
    provenance: { ...datasetReg.INITIAL_DATASET_REGISTRY[0].provenance, consentVerified: true },
    sha256: 'a'.repeat(64),
    validationReportRef: 'synth-val-1',
    status: 'validated',
  };
  const config = trainCfg.TRAINING_PRESETS[0];

  const offlineMissing = pipeline.runTrainingPipeline({
    experimentId: 'synth-offline-missing',
    dataset: synthDataset,
    config,
    executionMode: 'offline_worker',
    workerAvailable: false,
  });
  assert.equal(offlineMissing.overallStatus, 'blocked');
  assert.equal(offlineMissing.experiment.stageStatuses.training_execution_adapter, 'blocked');

  const remoteFuture = pipeline.runTrainingPipeline({
    experimentId: 'synth-remote-future',
    dataset: synthDataset,
    config,
    executionMode: 'future_remote_worker',
  });
  assert.equal(remoteFuture.overallStatus, 'blocked');
  assert.match(remoteFuture.experiment.validationErrors.join('\n'), /future_remote_worker/);
});

test('V5 pipeline rejects invalid feature schema, participant leakage, and broken 50-class prefix', () => {
  const dataset = {
    ...datasetReg.INITIAL_DATASET_REGISTRY[0],
    rawVectorSize: 1000,
  };
  const badConfig = structuredClone(trainCfg.TRAINING_PRESETS[0]);
  badConfig.featureDimensions = 256;
  badConfig.splits.allowParticipantLeakage = true;
  badConfig.classManifest[0] = 'tampered_first_class';

  const result = pipeline.runTrainingPipeline({
    experimentId: 'synth-invalid-1',
    dataset,
    config: badConfig,
    executionMode: 'dry_run',
  });

  assert.equal(result.overallStatus, 'failed');
  assert.equal(result.experiment.stageStatuses.vocabulary_class_index_verification, 'failed');
  assert.equal(result.experiment.stageStatuses.feature_schema_verification, 'failed');
  assert.equal(result.experiment.stageStatuses.participant_split_verification, 'failed');
});

test('V5 experiment registry enforces immutability and computes deterministic reproducibility diffs', () => {
  const dataset = datasetReg.INITIAL_DATASET_REGISTRY[0];
  const cfg1 = trainCfg.TRAINING_PRESETS[0];
  const cfg2 = { ...cfg1, randomSeed: 2026 };

  const run1 = pipeline.runTrainingPipeline({
    experimentId: 'synth-exp-a',
    dataset,
    config: cfg1,
    executionMode: 'dry_run',
  });
  const run2 = pipeline.runTrainingPipeline({
    experimentId: 'synth-exp-b',
    dataset,
    config: cfg2,
    executionMode: 'dry_run',
  });

  const finalized = expReg.finalizeExperimentRecord(run1.experiment);
  assert.equal(finalized.ok, true);
  assert.equal(finalized.record.finalized, true);

  const mutateAttempt = expReg.updateExperimentRecord(finalized.record, { randomSeed: 999 });
  assert.equal(mutateAttempt.ok, false);
  assert.match(mutateAttempt.error, /finalized/i);

  const diffSame = expReg.compareExperimentReproducibility(run1.experiment, run1.experiment);
  assert.equal(diffSame.identicalInputs, true);

  const diffSeed = expReg.compareExperimentReproducibility(run1.experiment, run2.experiment);
  assert.equal(diffSeed.identicalInputs, false);
  assert.ok(diffSeed.differences.some((d) => d.field === 'randomSeed'));
  assert.ok(diffSeed.differences.some((d) => d.field === 'trainingConfigHash'));
});

test('V5 offline worker flow validates synthetic checkpoint artifact, held-out evaluation, and model registry', () => {
  const config = trainCfg.TRAINING_PRESETS[0];
  const synthDataset = {
    ...datasetReg.INITIAL_DATASET_REGISTRY[0],
    datasetVersion: '0.0.1-synthetic-test',
    classManifest: config.classManifest,
    sampleCount: 150,
    participantCount: 4,
    participantSeparated: true,
    provenance: { ...datasetReg.INITIAL_DATASET_REGISTRY[0].provenance, consentVerified: true },
    sha256: 'a'.repeat(64),
    validationReportRef: 'synth-val-1',
    status: 'validated',
  };
  const synthArtifact = {
    artifactId: 'synth-ckpt-1',
    kind: 'checkpoint',
    pathOrRef: 'synthetic/best_model.pth',
    format: 'pth',
    sizeBytes: 2048000,
    sha256: 'd'.repeat(64),
    classCount: 50,
    compatibilityStatus: 'verified',
    errors: [],
  };
  const synthEval = {
    schema: 'signal.uzsl.evaluation-report',
    schemaVersion: 1,
    reportId: 'synth-eval-1',
    modelId: 'synth-model-1',
    modelVersion: '0.0.1-synthetic',
    datasetVersion: synthDataset.datasetVersion,
    splitType: 'held_out_test',
    participantSeparated: true,
    accuracy: 0.85,
    macroPrecision: 0.84,
    macroRecall: 0.83,
    macroF1: 0.835,
    unknownRejectionRate: 0.05,
    perClassMetrics: { bahor: { precision: 0.85, recall: 0.85, f1: 0.85, support: 10 } },
    confusionMatrix: Array.from({ length: 50 }, (_, r) =>
      Array.from({ length: 50 }, (__, c) => (r === c ? 3 : 0))
    ),
    evaluatedAt: '2026-12-09T00:00:00Z',
  };
  const synthModel = {
    ...modelReg.INITIAL_MODEL_REGISTRY[0],
    modelId: 'synth-model-1',
    modelVersion: '0.0.1-synthetic',
    isImmutableBaseline: false,
    checkpointSha256: synthArtifact.sha256,
    approvalStatus: 'evaluated',
    evaluationReport: synthEval,
  };

  const res = pipeline.runTrainingPipeline({
    experimentId: 'synth-offline-complete',
    dataset: synthDataset,
    config,
    executionMode: 'offline_worker',
    workerAvailable: true,
    checkpointArtifact: synthArtifact,
    evaluationReport: synthEval,
    candidateModel: synthModel,
  });

  assert.equal(res.overallStatus, 'blocked');
  assert.equal(res.didTrainRealWeights, false);
  assert.equal(res.experiment.didTrainRealWeights, false);
  assert.match(res.experiment.validationErrors.join(' '), /cannot be verified/);
  assert.equal(res.stages.find(s => s.stage === 'model_registry_integration').outputs.registered, false);
  assert.equal(res.experiment.stageStatuses.model_registry_integration, 'passed');
});
