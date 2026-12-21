const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function loadTypeScript(filename, replacements = [], cache = new Map()) {
  const resolved = path.resolve(filename);
  if (cache.has(resolved)) return cache.get(resolved).exports;
  let source = fs.readFileSync(resolved, 'utf8');
  for (const [pattern, replacement] of replacements) source = source.replace(pattern, replacement);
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
      if (fs.existsSync(`${base}.ts`)) return loadTypeScript(`${base}.ts`, replacements, cache);
      if (fs.existsSync(`${base}.json`)) return JSON.parse(fs.readFileSync(`${base}.json`, 'utf8'));
    }
    return require(specifier);
  };
  new Function('exports', 'require', 'module', compiled)(loaded.exports, localRequire, loaded);
  return loaded.exports;
}

test('expansion plan preserves checkpoint IDs, separates candidates, and includes no pretend samples', () => {
  const root = path.join(__dirname, '..');
  const plan = JSON.parse(fs.readFileSync(path.join(root, 'uzsl-service/training/vocabulary_expansion_plan.json'), 'utf8'));
  const backend = fs.readFileSync(path.join(root, 'uzsl-service/backend/config.py'), 'utf8');
  const match = backend.match(/DEFAULT_SIGNS\s*=\s*(\[[\s\S]*?\n\])/);
  assert.ok(match, 'backend checkpoint class order is present');
  const backendIds = Function(`return ${match[1]}`)();
  const frontend = loadTypeScript(path.join(root, 'src/data/uzslVocabulary.ts'));
  const frontendIds = frontend.UZSL_50_WORDS.map(({ id }) => id);
  const planIds = plan.legacyModel.classIds.map(({ id, outputIndex }, index) => {
    assert.equal(outputIndex, index);
    return id;
  });
  assert.deepEqual(planIds, backendIds);
  assert.deepEqual(planIds, frontendIds);
  assert.equal(planIds.length, 50);
  assert.ok(plan.proposedCandidates.length > 0);
  assert.ok(plan.proposedCandidates.every((item) => item.sampleCount === 0 && item.eligibleForTraining === false && item.reviewedBy === null));
  assert.equal(new Set(plan.proposedCandidates.map(({ id }) => id)).size, plan.proposedCandidates.length);
  assert.ok(plan.proposedCandidates.every(({ id }) => !backendIds.includes(id)));
});
