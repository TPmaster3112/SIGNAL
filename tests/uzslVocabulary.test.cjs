const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function loadTypeScript(filename, replacements = [], cache = new Map()) {
  const resolved = path.resolve(filename);
  if (cache.has(resolved)) return cache.get(resolved).exports;

  let source = fs.readFileSync(resolved, 'utf8');
  for (const [pattern, replacement] of replacements) {
    source = source.replace(pattern, replacement);
  }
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
        return require(base);
      }
      if (fs.existsSync(`${base}.ts`)) {
        return loadTypeScript(`${base}.ts`, replacements, cache);
      }
      if (fs.existsSync(`${base}.json`)) {
        return JSON.parse(fs.readFileSync(`${base}.json`, 'utf8'));
      }
    }
    return require(specifier);
  };

  new Function('exports', 'require', 'module', compiled)(loaded.exports, localRequire, loaded);
  return loaded.exports;
}

const root = path.join(__dirname, '..');
const vocabulary = loadTypeScript(path.join(root, 'src', 'data', 'uzslVocabulary.ts'));
const inference = loadTypeScript(
  path.join(root, 'src', 'services', 'uzslInference.ts'),
  [['import.meta.env', '({})']]
);

test('lightweight baseline module is identical to the dictionary export and has no expanded data dependency', () => {
  const file = path.join(root, 'src', 'data', 'uzslBaselineVocabulary.ts');
  const source = fs.readFileSync(file, 'utf8');
  assert.ok(!source.includes('uzslExpandedLexicon') && !source.includes('uzslVocabulary.ts'));
  const light = loadTypeScript(file);
  assert.deepEqual(light.UZSL_50_WORDS, vocabulary.UZSL_50_WORDS);
  assert.deepEqual([...light.BASELINE_50_IDS], [...vocabulary.BASELINE_50_IDS]);
  assert.deepEqual(light.UZSL_50_WORDS.map(w => w.id), Object.keys(inference.UZSL_LABELS));
});

test('trained UzSL vocabulary IDs exactly match the inference model output labels', () => {
  assert.equal(vocabulary.UZSL_50_WORDS.length, 50);
  assert.deepEqual(
    vocabulary.UZSL_50_WORDS.map((word) => word.id).sort(),
    Object.keys(inference.UZSL_LABELS).sort()
  );
});

test('baseline 50 class IDs preserve exact production order from backend config and baseline manifest', () => {
  const backend = fs.readFileSync(path.join(root, 'uzsl-service/backend/config.py'), 'utf8');
  const match = backend.match(/DEFAULT_SIGNS\s*=\s*(\[[\s\S]*?\n\])/);
  assert.ok(match, 'backend DEFAULT_SIGNS found');
  const backendIds = Function(`return ${match[1]}`)();
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'uzsl-service/training/baseline_manifest.v1.json'), 'utf8')
  );

  assert.deepEqual(
    vocabulary.UZSL_50_WORDS.map((w) => w.id),
    backendIds
  );
  assert.deepEqual(
    manifest.classes.map((c) => c.id),
    backendIds
  );
  assert.equal(
    manifest.baselineCheckpointSha256,
    'af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065'
  );
});

test('expanded vocabulary exceeds 1,000 concepts across 20+ categories with unique IDs and no duplicates', () => {
  const stats = vocabulary.getVocabularyStats();
  assert.equal(stats.trained, 50);
  assert.equal(stats.alphabet, 28);
  assert.ok(stats.total >= 1000, `Expected >= 1000 entries, got ${stats.total}`);
  assert.ok(stats.expansionCandidate >= 200, `Expected >= 200 expansion candidates, got ${stats.expansionCandidate}`);
  assert.ok(stats.categories >= 20, `Expected >= 20 categories, got ${stats.categories}`);

  const duplicateReport = vocabulary.detectVocabularyDuplicates(
    vocabulary.COMPLETE_VOCABULARY,
    vocabulary.BASELINE_50_IDS
  );
  assert.deepEqual(duplicateReport.duplicateIds, []);
  assert.deepEqual(duplicateReport.duplicateConceptKeys, []);
  assert.deepEqual(duplicateReport.baselineCollisions, []);
  assert.equal(duplicateReport.isClean, true);
});

test('all vocabulary entries have non-empty uzbek, latin, english, and category fields', () => {
  for (const entry of vocabulary.COMPLETE_VOCABULARY) {
    assert.ok(entry.id && entry.id.trim().length > 0, `Missing id`);
    assert.ok(entry.uzbek && entry.uzbek.trim().length > 0, `Missing uzbek for ${entry.id}`);
    assert.ok(entry.latin && entry.latin.trim().length > 0, `Missing latin for ${entry.id}`);
    assert.ok(entry.english && entry.english.trim().length > 0, `Missing english for ${entry.id}`);
    assert.ok(entry.category && entry.category.trim().length > 0, `Missing category for ${entry.id}`);
  }
});

test('recognition status strictly separates trained classes from unverified dictionary and candidate entries', () => {
  const trainedEntries = vocabulary.COMPLETE_VOCABULARY.filter(
    (entry) => entry.recognitionStatus === 'trained'
  );
  const nonTrainedEntries = vocabulary.COMPLETE_VOCABULARY.filter(
    (entry) => entry.recognitionStatus !== 'trained'
  );

  assert.equal(trainedEntries.length, 50);
  assert.ok(trainedEntries.every((entry) => entry.verified === true));
  assert.ok(nonTrainedEntries.every((entry) => entry.verified === false));
  assert.ok(nonTrainedEntries.every((entry) => !vocabulary.BASELINE_50_IDS.has(entry.id)));
});

test('search supports Cyrillic, Latin, apostrophe normalization, case-insensitivity, category filtering, and pagination', () => {
  // Cyrillic query finds Latin/Cyrillic entry
  const cyrillicResults = vocabulary.searchVocabulary('ўғил');
  assert.ok(cyrillicResults.some((entry) => entry.id === 'o_g_il'));

  // Apostrophe-stripped Latin query finds apostrophe entry
  const apostropheResults = vocabulary.searchVocabulary('bosh');
  assert.ok(apostropheResults.some((entry) => entry.id === "bo'sh"));

  // Curved apostrophe query matches straight apostrophe
  const curvedResults = vocabulary.searchVocabulary('O’g‘il');
  assert.ok(curvedResults.some((entry) => entry.id === 'o_g_il'));

  // Category filter
  const familyResults = vocabulary.searchVocabulary('', { category: 'family' });
  assert.ok(familyResults.length >= 40);
  assert.ok(familyResults.every((entry) => vocabulary.resolveCanonicalCategory(entry.category) === 'family'));

  // Pagination
  const page1 = vocabulary.paginateVocabulary(familyResults, 1, 10);
  const page2 = vocabulary.paginateVocabulary(familyResults, 2, 10);
  assert.equal(page1.items.length, 10);
  assert.notEqual(page1.items[0].id, page2.items[0].id);
});

test('duplicate detector flags synthetic duplicate IDs and baseline ID collisions', () => {
  const synthetic = [
    ...vocabulary.UZSL_50_WORDS.slice(0, 2),
    {
      id: 'bahor',
      uzbek: 'Баҳор',
      latin: 'Bahor',
      english: 'Spring duplicate',
      category: 'time',
      recognitionStatus: 'expansion_candidate',
      source: 'test',
      verified: false,
    },
  ];
  const report = vocabulary.detectVocabularyDuplicates(synthetic, vocabulary.BASELINE_50_IDS);
  assert.equal(report.isClean, false);
  assert.deepEqual(report.duplicateIds, ['bahor']);
  assert.deepEqual(report.baselineCollisions, ['bahor']);
});
