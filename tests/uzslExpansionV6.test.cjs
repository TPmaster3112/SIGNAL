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
const pipeline = loadTypeScript(path.join(root, 'src', 'services', 'uzslTrainingPipeline.ts'), cache);
const manifestSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslScalableClassManifest.ts'), cache);
const archSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslScalableArchitecture.ts'), cache);

test('V6 scalable class manifest preserves 50-class prefix, deterministic hash, and rejects unvalidated trainable entries', () => {
  const m1 = manifestSvc.buildScalableClassManifest(vocab.COMPLETE_VOCABULARY.slice(78, 88), {
    manifestVersion: '6.0.0-synth',
  });
  const m2 = manifestSvc.buildScalableClassManifest(vocab.COMPLETE_VOCABULARY.slice(78, 88), {
    manifestVersion: '6.0.0-synth',
  });

  assert.equal(m1.manifestSha256, m2.manifestSha256);
  assert.deepEqual(manifestSvc.validateScalableClassManifest(m1), []);
  assert.equal(m1.classes.length, 60);
  assert.deepEqual(
    m1.classes.slice(0, 50).map((c) => c.classId),
    vocab.UZSL_50_WORDS.map((w) => w.id)
  );
  assert.ok(m1.classes.slice(50).every((c) => c.trainable === false));

  // Tamper: mark dictionary_only/expansion_candidate as trainable
  const tampered = structuredClone(m1);
  tampered.classes[50].trainable = true;
  assert.match(
    manifestSvc.validateScalableClassManifest(tampered).join('\n'),
    /cannot be marked trainable/
  );

  // Tamper: duplicate ID & broken prefix
  const badPrefix = structuredClone(m1);
  badPrefix.classes[0].classId = 'broken_prefix';
  assert.match(
    manifestSvc.validateScalableClassManifest(badPrefix).join('\n'),
    /immutable prefix/
  );
});

test('V6 manifest comparison detects added classes and index shifts', () => {
  const base = manifestSvc.buildScalableClassManifest([], { manifestVersion: '6.0.0-base' });
  const target = manifestSvc.buildScalableClassManifest(vocab.COMPLETE_VOCABULARY.slice(78, 83), {
    manifestVersion: '6.0.0-next',
  });

  const diff = manifestSvc.compareScalableManifests(base, target);
  assert.equal(diff.addedClassIds.length, 5);
  assert.equal(diff.removedClassIds.length, 0);
  assert.equal(diff.isCompatibleWithBaselinePrefix, true);
});

test('V6 vocabulary partitioning preserves 100% reversible mapping and flags incomplete hierarchy metadata', () => {
  const manifest = manifestSvc.buildScalableClassManifest(vocab.COMPLETE_VOCABULARY.slice(78, 108));

  for (const strategy of ['flat', 'category', 'sharded']) {
    const part = manifestSvc.partitionVocabulary(manifest, strategy, { shardSize: 20 });
    assert.equal(part.isComplete, true);
    assert.equal(Object.keys(part.reverseMapping).length, manifest.classes.length);
    for (const cls of manifest.classes) {
      assert.equal(part.reverseMapping[cls.classId].globalIndex, cls.outputIndex);
    }
  }

  // Hierarchical partition without sign-verified hierarchy metadata must report incomplete
  const hier = manifestSvc.partitionVocabulary(manifest, 'hierarchical', {
    reviewedHierarchyRelations: [],
  });
  assert.equal(hier.isComplete, false);
  assert.ok(hier.incompleteReasons.length > 0);
  assert.equal(Object.keys(hier.reverseMapping).length, manifest.classes.length);
});

test('V6 architecture specs, open-set config, and inference stub remain isolated from production', () => {
  assert.equal(archSvc.SCALABLE_ARCHITECTURE_SPECS.length, 4);
  assert.ok(archSvc.SCALABLE_ARCHITECTURE_SPECS.every((s) => s.runtimeRoutingEnabled === false));

  const openSet = archSvc.createDefaultOpenSetConfig();
  assert.equal(openSet.productionConnected, false);
  assert.equal(openSet.isThresholdCalibrated, false);
  assert.deepEqual(archSvc.validateOpenSetConfig(openSet), []);

  const decision = archSvc.evaluateOpenSetPrediction(
    [
      { classId: 'bahor', score: 0.6 },
      { classId: 'qish', score: 0.5 },
    ],
    openSet
  );
  assert.equal(decision.rejectedAsUnknown, true);
  assert.equal(decision.isThresholdCalibrated, false);

  const manifest = manifestSvc.buildScalableClassManifest([]);
  const synthSeq = Array.from({ length: 32 }, () => Array(708).fill(0));
  const res = archSvc.runExperimentalInferenceStub(
    {
      requestId: 'synth-req-1',
      architectureId: 'embedding_retrieval',
      manifestVersion: manifest.manifestVersion,
      inputSequence: synthSeq,
      rawLandmarkVectorLength: 1662,
    },
    manifest
  );
  assert.equal(res.productionConnected, false);
  assert.equal(res.runtimeRoutingEnabled, false);
  assert.deepEqual(res.errors, []);
});

test('V6 scaling simulator & comparison produce theoretical estimates for 50..2000 classes without large allocations', () => {
  const comparison = archSvc.compareScalableArchitectures();
  assert.equal(comparison.length, 4);
  assert.ok(comparison.every((r) => r.isTheoreticalEstimate === true && r.v5PipelineCompatible));

  const sim = archSvc.simulateArchitectureScaling(
    'hybrid_hierarchical_embedding',
    [50, 100, 250, 500, 1000, 2000],
    '4gb-ram-cpu-planning'
  );
  assert.equal(sim.isTheoreticalEstimate, true);
  assert.equal(sim.scenarios.length, 6);
  assert.ok(sim.scenarios[0].estimatedRamMb <= sim.scenarios[5].estimatedRamMb);
});

test('V5 pipeline integrates V6 context and rejects invalid V6 manifest or productionConnected open-set config', () => {
  const dataset = datasetReg.INITIAL_DATASET_REGISTRY[0];
  const config = trainCfg.TRAINING_PRESETS[0];
  const manifest = manifestSvc.buildScalableClassManifest([]);
  const openSet = archSvc.createDefaultOpenSetConfig();

  const okRun = pipeline.runTrainingPipeline({
    experimentId: 'synth-v6-integ-1',
    dataset,
    config,
    executionMode: 'dry_run',
    v6Context: {
      architectureId: 'hybrid_hierarchical_embedding',
      scalableManifest: manifest,
      partitionStrategy: 'category',
      openSetConfig: openSet,
    },
  });
  assert.equal(okRun.overallStatus, 'dry_run_validated');
  assert.equal(okRun.experiment.v6Spec.architectureId, 'hybrid_hierarchical_embedding');
  assert.equal(okRun.experiment.v6Spec.classManifestHash, manifest.manifestSha256);

  const badOpenSet = { ...openSet, productionConnected: true };
  const badRun = pipeline.runTrainingPipeline({
    experimentId: 'synth-v6-integ-bad',
    dataset,
    config,
    executionMode: 'dry_run',
    v6Context: {
      architectureId: 'hybrid_hierarchical_embedding',
      scalableManifest: manifest,
      partitionStrategy: 'category',
      openSetConfig: badOpenSet,
    },
  });
  assert.equal(badRun.overallStatus, 'failed');
  assert.match(badRun.experiment.validationErrors.join('\n'), /productionConnected=false/);
});
