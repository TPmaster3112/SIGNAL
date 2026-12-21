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
const modelReg = loadTypeScript(path.join(root, 'src', 'services', 'uzslModelRegistry.ts'), cache);
const v7 = loadTypeScript(path.join(root, 'src', 'services', 'uzslExpansionV7.ts'), cache);

test('V7 roadmap reports exact milestone counts without counting dictionary words as trained signs', () => {
  const roadmap = v7.buildExpansionRoadmap(
    vocab.COMPLETE_VOCABULARY,
    datasetReg.INITIAL_DATASET_REGISTRY,
    modelReg.INITIAL_MODEL_REGISTRY
  );

  assert.deepEqual(
    roadmap.map((m) => m.targetClasses),
    [50, 100, 250, 500, 1000, 2000]
  );

  for (const m of roadmap) {
    assert.equal(m.existingProductionClasses, 50);
    assert.equal(m.uniqueCandidateConcepts, 472);
    assert.equal(m.dictionaryOnlyConcepts, 860);
    assert.equal(m.reservedFutureCapacity, m.targetClasses === 2000 ? 618 : 0);
    assert.equal(m.classesActuallyTrainedAndEvaluated, 50);
    assert.equal(m.dataReadyClasses, 0);
    assert.equal(m.classesEligibleForTraining, 0);
    assert.equal(m.missingClassesToMilestone, m.targetClasses - 50);
  }
});

test('V7 expansion batches (+50, +150, +250, +500) are deterministic, non-overlapping, and exclude baseline 50', () => {
  const b1 = v7.generateV7ExpansionBatches(vocab.COMPLETE_VOCABULARY);
  const b2 = v7.generateV7ExpansionBatches(vocab.COMPLETE_VOCABULARY);

  assert.deepEqual(b1, b2);
  assert.deepEqual(
    b1.map((b) => b.concepts.length),
    [50, 150, 250, 500]
  );
  assert.deepEqual(
    b1.map((b) => [b.expansionCandidateCount, b.dictionaryConceptCount]),
    [
      [50, 0],
      [150, 0],
      [250, 0],
      [22, 478],
    ]
  );

  const vocabIds = new Set(vocab.COMPLETE_VOCABULARY.map((e) => e.id));
  const allIds = b1.flatMap((b) => b.concepts.map((c) => c.conceptId));
  assert.equal(new Set(allIds).size, 950);
  assert.ok(allIds.every((id) => vocabIds.has(id)));
  assert.ok(allIds.every((id) => !vocab.BASELINE_50_IDS.has(id)));
  assert.ok(b1.every((b) => b.approved === false && b.concepts.every((c) => c.approved === false)));
});

test('V7 source inventory distinguishes UzSL dynamic, alphabet-only, spoken text, and ASL sources', () => {
  const sources = v7.UZSL_SOURCE_INVENTORY;
  assert.ok(sources.length >= 6);

  const spokenText = sources.find((s) => s.sourceCategory === 'spoken_uzbek_text');
  assert.ok(spokenText);
  assert.equal(spokenText.containsRealUzSL, false);

  const otherSl = sources.find((s) => s.sourceCategory === 'other_sign_language');
  assert.ok(otherSl);
  assert.equal(otherSl.containsRealUzSL, false);
  assert.equal(otherSl.authorizationStatus, 'excluded');

  const alphabetOnly = sources.find((s) => s.sourceCategory === 'uzsl_alphabet_only');
  assert.ok(alphabetOnly);
  assert.equal(alphabetOnly.mappableToSignal, false);

  for (const sourceId of ['cau-ist-2026-proprietary-500', 'cau-signly-2026-companion-500']) {
    const paper = sources.find((s) => s.sourceId === sourceId);
    assert.ok(paper);
    assert.equal(paper.sourceCategory, 'uzsl_paper_no_data');
    assert.equal(paper.authorizationStatus, 'permission_required');
    assert.equal(paper.researchPermitted, false);
    assert.equal(paper.mappableToSignal, false);
    assert.equal(paper.documentedClasses, null);
  }
});

test('V7 class coverage report tracks 950 planned classes with 0 training-eligible until real consented data exists', () => {
  const batches = v7.generateV7ExpansionBatches(vocab.COMPLETE_VOCABULARY);
  const coverage = v7.buildV7ClassCoverageReport(batches, datasetReg.INITIAL_DATASET_REGISTRY);

  assert.equal(coverage.totalTrackedClasses, 950);
  assert.equal(coverage.suitableSamplesCount, 0);
  assert.equal(coverage.eligibleForTrainingCount, 0);
  assert.deepEqual(coverage.inputRequirements, {
    rawVectorSize: 1662,
    sequenceLength: 32,
    featureDimensions: 708,
  });

  const csv = v7.exportV7BatchesAsCsv(batches);
  assert.equal(csv.split('\n').length, 951);
});
