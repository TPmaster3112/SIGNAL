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
      if (fs.existsSync(base) && fs.statSync(base).isFile()) return require(base);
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
const engine = loadTypeScript(path.join(root, 'src', 'services', 'uzslExpansionEngine.ts'), cache);

test('prioritizeExpansionCandidates scores all 472 candidates deterministically with valid tiers', () => {
  const run1 = engine.prioritizeExpansionCandidates(vocab.COMPLETE_VOCABULARY);
  const run2 = engine.prioritizeExpansionCandidates(vocab.COMPLETE_VOCABULARY);

  assert.equal(run1.scoredCandidates.length, 472);
  assert.deepEqual(
    run1.scoredCandidates.map((c) => [c.id, c.priorityScore, c.priorityTier]),
    run2.scoredCandidates.map((c) => [c.id, c.priorityScore, c.priorityTier])
  );

  for (const item of run1.scoredCandidates) {
    const factorSum = item.factors.reduce((sum, f) => sum + f.score, 0);
    assert.equal(item.priorityScore, factorSum);
    assert.ok(['P1-Critical', 'P2-High', 'P3-Medium', 'P4-Low'].includes(item.priorityTier));
    assert.equal(item.readinessStatus, 'expansion_candidate');
    assert.ok(item.reviewRequirements.length > 0);
  }
});

test('runVocabularyQualityCheck detects synthetic duplicates, script mismatch, missing fields, and synonyms', () => {
  const synthetic = [
    ...vocab.UZSL_50_WORDS.slice(0, 2),
    {
      id: 'test_dup',
      uzbek: 'Тест',
      latin: 'BoshqaSoz',
      english: '',
      category: 'invalid_cat',
      recognitionStatus: 'trained',
      source: 'test',
      verified: true,
    },
    {
      id: 'test_dup',
      uzbek: 'Салом',
      latin: 'Salom',
      english: 'Hello',
      category: 'communication',
      recognitionStatus: 'expansion_candidate',
      source: 'test',
      verified: true,
    },
    {
      id: 'test_syn_2',
      uzbek: 'Ассалом',
      latin: 'Assalom',
      english: 'Hello',
      category: 'communication',
      recognitionStatus: 'dictionary',
      source: 'test',
      verified: false,
    },
  ];

  const report = engine.runVocabularyQualityCheck(synthetic, vocab.BASELINE_50_IDS);
  assert.deepEqual(report.duplicateIds, ['test_dup']);
  assert.ok(report.latinCyrillicInconsistencies.some((item) => item.id === 'test_dup'));
  assert.ok(report.missingEnglishTranslations.includes('test_dup'));
  assert.ok(report.invalidCategories.some((item) => item.id === 'test_dup'));
  assert.ok(report.inconsistentRecognitionStatuses.length >= 2);
  assert.ok(report.synonymCandidates.some((group) => group.englishKey === 'hello'));
});

test('class readiness pipeline enforces sequential stages and distinguishes linguistic vs technical validation', () => {
  // Cannot skip stages
  const skip = engine.transitionStage('dictionary', 'linguistically_reviewed', {
    linguistReviewerId: 'rev-1',
    glossApproved: true,
    gestureDescription: 'desc',
  });
  assert.equal(skip.ok, false);
  assert.match(skip.error, /Cannot skip stages/);

  // Cannot pass linguistic review without reviewer & description
  const missingLinguist = engine.transitionStage('linguistic_review_pending', 'linguistically_reviewed', {});
  assert.equal(missingLinguist.ok, false);
  assert.match(missingLinguist.error, /Linguistic validation/);

  // Cannot pass dataset_ready with fewer than 3 participants
  const lowParticipants = engine.transitionStage('data_collection_ready', 'dataset_ready', {
    datasetValidated: true,
    participantCount: 2,
    sampleCount: 30,
  });
  assert.equal(lowParticipants.ok, false);
  assert.match(lowParticipants.error, />=3 participants/);

  // Valid full sequential progression
  let stage = 'dictionary';
  for (const [nextStage, ctx] of [
    ['expansion_candidate', {}],
    ['linguistic_review_pending', {}],
    ['linguistically_reviewed', { linguistReviewerId: 'uzsl-expert-1', glossApproved: true, gestureDescription: 'Two-hand sign' }],
    ['data_collection_ready', { collectionManifestId: 'manifest-v2', linguistReviewerId: 'uzsl-expert-1', glossApproved: true }],
    ['dataset_ready', { datasetValidated: true, participantCount: 4, sampleCount: 20 }],
    ['evaluation_ready', { evaluationPassed: true }],
    ['validated', { linguistReviewerId: 'uzsl-expert-1', glossApproved: true, evaluationPassed: true }],
  ]) {
    const res = engine.transitionStage(stage, nextStage, ctx);
    assert.equal(res.ok, true, `Expected ${stage} -> ${nextStage} to succeed`);
    stage = res.stage;
  }
  assert.equal(stage, 'validated');
});

test('batch expansion manifest preserves 50-class baseline prefix and rejects tampered manifests', () => {
  const { scoredCandidates } = engine.prioritizeExpansionCandidates(vocab.COMPLETE_VOCABULARY);
  const manifest = engine.generateBatchExpansionManifest(scoredCandidates, {
    batchId: 'batch-top-25',
    manifestVersion: '2.0.0-draft',
    batchSize: 25,
  });

  assert.equal(manifest.classes.length, 75);
  assert.deepEqual(engine.validateBatchManifestCompatibility(manifest), []);
  assert.deepEqual(
    manifest.classes.slice(0, 50).map((c) => c.id),
    vocab.UZSL_50_WORDS.map((w) => w.id)
  );
  assert.ok(manifest.classes.slice(50).every((c) => c.eligibleForTraining === false));

  // Tamper check
  const tampered = structuredClone(manifest);
  tampered.classes[50].eligibleForTraining = true;
  assert.match(
    engine.validateBatchManifestCompatibility(tampered).join('\n'),
    /Unreviewed candidate/
  );
});
