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
const engine = loadTypeScript(path.join(root, 'src', 'services', 'uzslExpansionEngine.ts'), cache);
const graphSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslSemanticGraph.ts'), cache);
const clusterSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslConceptClustering.ts'), cache);
const gestureSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslGestureRecord.ts'), cache);
const archSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslRecognitionArchitecture.ts'), cache);
const taskSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslCollectionTaskGenerator.ts'), cache);

test('semantic graph validates curated relations, supports traversal, orphan lookup, and deterministic export', () => {
  const graph1 = graphSvc.buildSemanticGraph(vocab.COMPLETE_VOCABULARY, graphSvc.CURATED_SEMANTIC_RELATIONS);
  const graph2 = graphSvc.buildSemanticGraph(vocab.COMPLETE_VOCABULARY, graphSvc.CURATED_SEMANTIC_RELATIONS);

  assert.equal(graph1.validation.isValid, true);
  assert.deepEqual(graph1.validation.invalidReferences, []);
  assert.deepEqual(graph1.validation.duplicateEdges, []);
  assert.deepEqual(graph1.validation.selfReferences, []);
  assert.deepEqual(graph1.validation.cycles, []);

  const oilaHierarchy = graphSvc.getHierarchy(graph1, 'oila');
  assert.ok(oilaHierarchy.narrower.includes('ona'));
  assert.ok(oilaHierarchy.narrower.includes('ota'));

  const onaNeighbors = graphSvc.getNeighbors(graph1, 'ona');
  assert.ok(onaNeighbors.some((n) => n.neighborId === 'oila'));

  const orphans = graphSvc.findOrphanConcepts(graph1);
  assert.ok(orphans.length > 0);

  const export1 = graphSvc.exportSemanticGraph(graph1);
  const export2 = graphSvc.exportSemanticGraph(graph2);
  assert.deepEqual(export1, export2);
  assert.equal(graphSvc.validateSemanticGraphImport(export1, vocab.COMPLETE_VOCABULARY).valid, true);
});

test('semantic graph rejects invalid references, duplicate edges, self-references, contradictions, and hierarchy cycles', () => {
  const badRelations = [
    { id: 'r1', sourceId: 'nonexistent_id', targetId: 'oila', type: 'related', origin: 'curated_lexical', isSignLanguageVerified: false, evidence: 'test', confidence: 0.5, reviewStatus: 'unreviewed', datasetVersion: 'v3' },
    { id: 'r2', sourceId: 'oila', targetId: 'oila', type: 'related', origin: 'curated_lexical', isSignLanguageVerified: false, evidence: 'test', confidence: 0.5, reviewStatus: 'unreviewed', datasetVersion: 'v3' },
    { id: 'r3', sourceId: 'ona', targetId: 'ota', type: 'contrast', origin: 'curated_lexical', isSignLanguageVerified: false, evidence: 'test', confidence: 0.5, reviewStatus: 'unreviewed', datasetVersion: 'v3' },
    { id: 'r4', sourceId: 'ota', targetId: 'ona', type: 'contrast', origin: 'curated_lexical', isSignLanguageVerified: false, evidence: 'test', confidence: 0.5, reviewStatus: 'unreviewed', datasetVersion: 'v3' },
    { id: 'r5', sourceId: 'ona', targetId: 'ota', type: 'synonym_candidate', origin: 'curated_lexical', isSignLanguageVerified: false, evidence: 'test', confidence: 0.5, reviewStatus: 'unreviewed', datasetVersion: 'v3' },
    { id: 'r6', sourceId: 'oila', targetId: 'ona', type: 'broader', origin: 'curated_lexical', isSignLanguageVerified: false, evidence: 'test', confidence: 0.9, reviewStatus: 'unreviewed', datasetVersion: 'v3' },
    { id: 'r7', sourceId: 'ona', targetId: 'oila', type: 'broader', origin: 'curated_lexical', isSignLanguageVerified: false, evidence: 'test', confidence: 0.9, reviewStatus: 'unreviewed', datasetVersion: 'v3' },
  ];

  const report = graphSvc.validateSemanticGraph(vocab.COMPLETE_VOCABULARY, badRelations);
  assert.equal(report.isValid, false);
  assert.equal(report.invalidReferences.length, 1);
  assert.deepEqual(report.selfReferences, ['r2']);
  assert.equal(report.duplicateEdges.length, 1);
  assert.equal(report.contradictoryRelations.length, 1);
  assert.ok(report.cycles.length >= 1);
});

test('lexical clustering labels all clusters as lexical_only without claiming gesture similarity or merging', () => {
  const beforeCount = vocab.COMPLETE_VOCABULARY.length;
  const report = clusterSvc.buildLexicalClusters(vocab.COMPLETE_VOCABULARY, graphSvc.CURATED_SEMANTIC_RELATIONS);

  assert.equal(vocab.COMPLETE_VOCABULARY.length, beforeCount);
  assert.equal(report.similarityDomain, 'lexical_only');
  assert.ok(report.clusterCount > 0);
  assert.ok(report.clusters.every((c) => c.similarityDomain === 'lexical_only' && c.gestureSimilarityClaimed === false));
  assert.ok(report.nearDuplicateWarnings.length > 0);
  assert.ok(report.synonymCandidateClusters.length > 0);
});

test('gesture record schema enforces review, provenance, and no-biometric rules', () => {
  const blank = gestureSvc.createUndocumentedGestureRecord(vocab.COMPLETE_VOCABULARY[60]);
  const knownIds = new Set(vocab.COMPLETE_VOCABULARY.map((e) => e.id));
  assert.deepEqual(gestureSvc.validateGestureRecord(blank, knownIds), []);

  const invalidReviewed = {
    ...blank,
    reviewStatus: 'reviewed',
    provenance: { ...blank.provenance, rawVideoStored: true },
  };
  const errors = gestureSvc.validateGestureRecord(invalidReviewed, knownIds).join('\n');
  assert.match(errors, /rawVideoStored must be false/);
  assert.match(errors, /requires reviewedGloss/);
  assert.match(errors, /requires reviewer\.reviewerId/);
  assert.match(errors, /consentVerified=true/);

  const conflictingNoNotes = {
    ...blank,
    reviewStatus: 'conflicting_evidence',
  };
  assert.match(
    gestureSvc.validateGestureRecord(conflictingNoNotes, knownIds).join('\n'),
    /requires reviewer\.notes/
  );
});

test('collection task generator enforces consent/review gates and deterministic CSV/JSON exports', () => {
  const { scoredCandidates } = engine.prioritizeExpansionCandidates(vocab.COMPLETE_VOCABULARY);
  const batch1 = taskSvc.generateCollectionTaskBatch(scoredCandidates, {
    batchId: 'v3-batch-1',
    batchSize: 20,
    minSamplesPerConcept: 15,
    minParticipantsPerConcept: 3,
    consentGateConfirmed: false,
  });
  const batch2 = taskSvc.generateCollectionTaskBatch(scoredCandidates, {
    batchId: 'v3-batch-1',
    batchSize: 20,
    minSamplesPerConcept: 15,
    minParticipantsPerConcept: 3,
    consentGateConfirmed: false,
  });

  assert.deepEqual(batch1, batch2);
  assert.equal(batch1.tasks.length, 20);
  assert.equal(batch1.integrityValidation.isValid, true);
  assert.equal(batch1.summary.collectionReadyTasks, 0);
  assert.ok(batch1.tasks.every((t) => t.isCollectionReady === false));

  const csv = taskSvc.exportCollectionTasksAsCsv(batch1);
  assert.equal(csv.split('\n').length, 21);

  const tampered = structuredClone(batch1);
  tampered.tasks[0].isCollectionReady = true;
  assert.match(taskSvc.validateCollectionTaskManifest(tampered).join('\n'), /cannot be isCollectionReady=true/);
});

test('recognition architecture spec preserves 50-class baseline and disables runtime routing', () => {
  const spec = archSvc.exportRecognitionArchitectureSpec();
  assert.equal(spec.productionBaseline.classCount, 50);
  assert.equal(spec.productionBaseline.runtimeRoutingEnabled, false);
  assert.equal(
    spec.productionBaseline.checkpointSha256,
    'af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065'
  );
  assert.equal(spec.options.length, 5);
});
