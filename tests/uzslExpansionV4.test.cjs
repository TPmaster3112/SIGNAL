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
const vocab = loadTypeScript(path.join(root, 'src', 'data', 'uzslVocabulary.ts'), cache);
const datasetReg = loadTypeScript(path.join(root, 'src', 'services', 'uzslDatasetRegistry.ts'), cache);
const trainCfg = loadTypeScript(path.join(root, 'src', 'services', 'uzslTrainingConfig.ts'), cache);
const trainJob = loadTypeScript(path.join(root, 'src', 'services', 'uzslTrainingJob.ts'), cache);
const modelReg = loadTypeScript(path.join(root, 'src', 'services', 'uzslModelRegistry.ts'), cache);
const evalSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslEvaluation.ts'), cache);
const promoSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslModelPromotion.ts'), cache);

test('dataset registry validates initial draft, blocks empty validation, and compares versions', () => {
  assert.deepEqual(datasetReg.validateDatasetRegistryCollection(datasetReg.INITIAL_DATASET_REGISTRY), []);

  const draft = datasetReg.INITIAL_DATASET_REGISTRY[0];
  const emptyImport = datasetReg.transitionDatasetStatus(draft, 'imported');
  assert.equal(emptyImport.ok, false);
  assert.match(emptyImport.error, /empty dataset/i);

  const skip = datasetReg.transitionDatasetStatus(draft, 'validated');
  assert.equal(skip.ok, false);
  assert.match(skip.error, /Cannot skip/);

  const v1 = {
    ...draft,
    datasetVersion: '1.0.0',
    classManifest: ['assalomu_alaykum', 'bahor'],
    sampleCount: 30,
    classDistribution: { assalomu_alaykum: 15, bahor: 15 },
    participantCount: 4,
    participantSeparated: true,
    provenance: { ...draft.provenance, consentVerified: true },
    sha256: 'a'.repeat(64),
    validationReportRef: 'val-1',
    status: 'validated',
  };
  const v2 = {
    ...v1,
    datasetVersion: '2.0.0',
    classManifest: ['assalomu_alaykum', 'bahor', 'oila'],
    sampleCount: 50,
    classDistribution: { assalomu_alaykum: 20, bahor: 15, oila: 15 },
    parentDatasetVersion: '1.0.0',
  };

  const shaMismatch = datasetReg.transitionDatasetStatus({ ...v1, status: 'imported' }, 'validated', {
    expectedSha256: 'b'.repeat(64),
  });
  assert.equal(shaMismatch.ok, false);
  assert.match(shaMismatch.error, /SHA-256/);

  const diff = datasetReg.compareDatasetVersions(v1, v2);
  assert.deepEqual(diff.addedClasses, ['oila']);
  assert.equal(diff.addedSamples, 20);
});

test('training config validates CPU presets and blocks leakage or dictionary-only classes', () => {
  const preset = trainCfg.TRAINING_PRESETS[0];
  assert.deepEqual(trainCfg.validateTrainingConfig(preset, { vocabulary: vocab.COMPLETE_VOCABULARY }), []);

  const leaky = structuredClone(preset);
  leaky.splits.allowParticipantLeakage = true;
  assert.match(trainCfg.validateTrainingConfig(leaky).join('\n'), /allowParticipantLeakage/);

  const badDims = structuredClone(preset);
  badDims.featureDimensions = 512;
  assert.match(trainCfg.validateTrainingConfig(badDims).join('\n'), /708/);

  const withDictWord = structuredClone(preset);
  withDictWord.classManifest.push('oila');
  withDictWord.numClasses = 51;
  assert.match(
    trainCfg.validateTrainingConfig(withDictWord, { vocabulary: vocab.COMPLETE_VOCABULARY }).join('\n'),
    /Unapproved or dictionary-only/
  );
});

test('training job lifecycle enforces transitions and forbids dry_run completion as trained weights', () => {
  const preset = trainCfg.TRAINING_PRESETS[0];
  const created = trainJob.createTrainingJob(preset, { jobId: 'job-dry-1', executionMode: 'dry_run' });
  assert.equal(created.ok, true);
  assert.equal(created.job.didTrainRealWeights, false);

  const queued = trainJob.transitionTrainingJob(created.job, 'queued');
  assert.equal(queued.ok, true);
  const running = trainJob.transitionTrainingJob(queued.job, 'running');
  assert.equal(running.ok, true);

  const illegalComplete = trainJob.transitionTrainingJob(running.job, 'completed');
  assert.equal(illegalComplete.ok, false);
  assert.match(illegalComplete.error, /dry_run/);

  const cancelled = trainJob.transitionTrainingJob(running.job, 'cancelled', { reason: 'User cancelled' });
  assert.equal(cancelled.ok, true);
});

test('model registry, evaluation validator, and promotion safety block unapproved or unverified promotions', () => {
  assert.deepEqual(modelReg.validateModelRegistryCollection(modelReg.INITIAL_MODEL_REGISTRY), []);

  const baselineModel = modelReg.INITIAL_MODEL_REGISTRY[0];
  const draftDataset = datasetReg.INITIAL_DATASET_REGISTRY[0];

  // Baseline cannot be promoted onto itself or mutated
  const baselineTransition = modelReg.canTransitionModelStatus(baselineModel, 'archived');
  assert.equal(baselineTransition.allowed, false);

  // Train split rejected as held-out test evidence
  const fakeTrainEval = {
    schema: 'signal.uzsl.evaluation-report',
    schemaVersion: 1,
    reportId: 'eval-1',
    modelId: 'uzsl-exp-1',
    modelVersion: '0.2.0',
    datasetVersion: '1.0.0',
    splitType: 'train',
    participantSeparated: false,
    accuracy: 0.99,
    macroPrecision: 0.99,
    macroRecall: 0.99,
    macroF1: 0.99,
    unknownRejectionRate: 0.01,
    perClassMetrics: { bahor: { precision: 1, recall: 1, f1: 1, support: 10 } },
    confusionMatrix: [[10]],
    evaluatedAt: '2026-12-09T00:00:00Z',
  };
  assert.match(
    evalSvc.validateEvaluationReport(fakeTrainEval, { requireHeldOutSplit: true }).join('\n'),
    /held-out test/
  );

  // Promotion rejected without evaluation, approved dataset, or approverId
  const candidateModel = {
    ...baselineModel,
    modelId: 'uzsl-exp-1',
    modelVersion: '0.2.0',
    isImmutableBaseline: false,
    approvalStatus: 'trained',
    checkpointSha256: 'c'.repeat(64),
    evaluationReport: null,
  };
  const promoRejected = promoSvc.proposeModelPromotion(candidateModel, draftDataset, { approverId: '' });
  assert.equal(promoRejected.ok, false);
  assert.ok(promoRejected.blockingReasons.length >= 3);
});

test('App.tsx lazy-loads /model-lab route', () => {
  const appSource = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  assert.match(appSource, /lazy\(\(\) => import\('\.\/pages\/UzSLModelLabPage'\)/);
  assert.match(appSource, /path="\/model-lab"/);
});

test('promotion requires a measured checkpoint digest and evaluation from the same reviewed model', () => {
  const baseline = modelReg.INITIAL_MODEL_REGISTRY[0];
  const candidate = { ...baseline, modelId: 'test-only', isImmutableBaseline: false,
    evaluationReport: {modelId:'other',modelVersion:'0',datasetVersion:'0',
      perClassMetrics:{}, confusionMatrix:[], participantSeparated:false} };
  const result = promoSvc.evaluatePromotionEligibility(candidate, datasetReg.INITIAL_DATASET_REGISTRY[0], {approverId:'test'});
  assert.equal(result.eligible,false);
  const reasons = result.blockingReasons.join(' ');
  assert.match(reasons,/Checkpoint SHA-256/);
  assert.match(reasons,/different model/);
  assert.match(reasons,/positive held-out support/);
  assert.match(reasons,/approved_for_training/);
});
