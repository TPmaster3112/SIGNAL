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
const lexicon = loadTypeScript(path.join(root, 'src', 'services', 'uzslLexicon.ts'), cache);
const engine = loadTypeScript(path.join(root, 'src', 'services', 'uzslExpansionEngine.ts'), cache);
const graphSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslSemanticGraph.ts'), cache);
const clusterSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslConceptClustering.ts'), cache);
const gestureSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslGestureRecord.ts'), cache);
const taskSvc = loadTypeScript(path.join(root, 'src', 'services', 'uzslCollectionTaskGenerator.ts'), cache);
const jsonIo = loadTypeScript(path.join(root, 'src', 'services', 'uzslJsonIo.ts'), cache);

test('App.tsx wires lazy-loaded routes for Dictionary, Expansion, Collection Tasks, and Data Collection', () => {
  const appSource = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  assert.match(appSource, /lazy\(\(\) =>\s*import\('\.\/pages\/DictionaryPage'\)/);
  assert.match(appSource, /lazy\(\(\) =>\s*import\('\.\/pages\/ExpansionDashboardPage'\)/);
  assert.match(appSource, /lazy\(\(\) =>\s*import\('\.\/pages\/UzSLCollectionTasksPage'\)/);
  assert.match(appSource, /path="\/dictionary"/);
  assert.match(appSource, /path="\/expansion"/);
  assert.match(appSource, /path="\/collection-tasks"/);
  assert.match(appSource, /path="\/uzsl-data"/);
});

test('end-to-end V1->V2->V3 workflow connects dictionary lookup, candidate scoring, semantic graph, clustering, gesture docs, and task planning', () => {
  const matches = vocab.searchVocabulary('oila');
  const oila = matches.find((entry) => entry.id === 'oila');
  assert.ok(oila, 'oila found in dictionary');
  assert.notEqual(oila.recognitionStatus, 'trained');
  assert.equal(oila.verified, false);

  const prioritized = engine.prioritizeExpansionCandidates(vocab.COMPLETE_VOCABULARY);
  const scoredOila = prioritized.scoredCandidates.find((c) => c.id === 'oila');
  assert.ok(scoredOila, 'oila scored as expansion candidate');

  const graph = graphSvc.buildSemanticGraph(vocab.COMPLETE_VOCABULARY, graphSvc.CURATED_SEMANTIC_RELATIONS);
  assert.ok(graphSvc.getNeighbors(graph, 'oila').length > 0);

  const clusters = clusterSvc.buildLexicalClusters(vocab.COMPLETE_VOCABULARY, graphSvc.CURATED_SEMANTIC_RELATIONS);
  assert.equal(clusters.similarityDomain, 'lexical_only');

  const gestureDoc = gestureSvc.createUndocumentedGestureRecord(oila);
  assert.equal(gestureDoc.reviewStatus, 'not_documented');
  assert.deepEqual(gestureSvc.validateGestureRecord(gestureDoc), []);

  const taskBatch = taskSvc.generateCollectionTaskBatch([scoredOila], {
    batchId: 'e2e-oila',
    batchSize: 1,
    consentGateConfirmed: false,
  });
  assert.equal(taskBatch.tasks.length, 1);
  assert.equal(taskBatch.tasks[0].isCollectionReady, false);
});

test('safe JSON import parser rejects malformed JSON, unsupported schemas, and invalid vocabulary entries', () => {
  const badJson = jsonIo.parseAndValidateJsonString('{not valid json', taskSvc.validateCollectionTaskManifest);
  assert.equal(badJson.ok, false);
  assert.match(badJson.errors[0], /Malformed JSON/);

  const wrongSchema = jsonIo.parseAndValidateJsonString(
    JSON.stringify({ schema: 'wrong.schema', schemaVersion: 99 }),
    taskSvc.validateCollectionTaskManifest
  );
  assert.equal(wrongSchema.ok, false);
  assert.match(wrongSchema.errors.join('\n'), /Unsupported collection task manifest/);

  const badVocab = jsonIo.parseAndValidateJsonString(
    JSON.stringify([{ id: '', uzbek: 'А', latin: 'A', english: 'A', category: 'family', recognitionStatus: 'invalid', verified: 'yes' }]),
    lexicon.validateVocabularyArray
  );
  assert.equal(badVocab.ok, false);
  assert.match(badVocab.errors.join('\n'), /recognitionStatus is invalid/);
});

test('CSV export neutralizes spreadsheet formula injection prefixes', () => {
  const maliciousManifest = {
    schema: 'signal.uzsl.collection-task-manifest',
    schemaVersion: 1,
    dataVersion: 'v3.0.0',
    baselineManifestVersion: 'baseline-50-v1',
    sourceVocabularyVersion: 'v1.410',
    batchId: 'csv-sec-test',
    manifestVersion: '3.0.0-planning',
    planningNote: 'test',
    planningTargets: {
      minParticipantsPerConcept: 3,
      recommendedParticipantsPerConcept: 10,
      minSamplesPerConcept: 15,
      recommendedSamplesPerConcept: 30,
    },
    summary: {
      totalTasks: 1,
      collectionReadyTasks: 0,
      blockedByLinguisticReview: 1,
      blockedByConsentGate: 1,
      totalPlannedMinSamples: 15,
      totalPlannedRecommendedSamples: 30,
    },
    integrityValidation: { isValid: true, errors: [] },
    tasks: [
      {
        conceptId: '=CMD("calc")',
        displayGloss: '+SUM(A1:A2)',
        latin: '-1+1',
        translation: '@evil',
        category: 'family',
        readinessStage: 'expansion_candidate',
        priorityTier: 'P1-Critical',
        priorityScore: 80,
        requiredSampleTarget: 15,
        recommendedSampleTarget: 30,
        minParticipantTarget: 3,
        recommendedParticipantTarget: 10,
        observedSamples: 0,
        observedParticipants: 0,
        reviewRequirements: [],
        linguisticReviewSatisfied: false,
        consentGateSatisfied: false,
        isCollectionReady: false,
        consentRequirement: 'required',
        provenanceRequirement: 'required',
        manifestVersion: '3.0.0-planning',
      },
    ],
  };

  const csv = taskSvc.exportCollectionTasksAsCsv(maliciousManifest);
  const dataRow = csv.split('\n')[1];
  assert.ok(dataRow.includes("'=CMD"));
  assert.ok(dataRow.includes("'+SUM"));
  assert.ok(dataRow.includes("'-1+1"));
  assert.ok(dataRow.includes("'@evil"));
});

test('data_collection_ready transition blocks missing linguistic approval', () => {
  const res = engine.transitionStage('linguistically_reviewed', 'data_collection_ready', {
    collectionManifestId: 'manifest-v3',
  });
  assert.equal(res.ok, false);
  assert.match(res.error, /linguistReviewerId/);
});
