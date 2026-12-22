const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const spec = require('../src/data/uzslResearch.json');

const source = fs.readFileSync(path.join(__dirname, '../src/services/research/motion.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const api = {};
new Function('exports', compiled)(api);
const { normalizeFrame, buildMotion, rankSuggestions } = api;

// Geometry fixtures only. These are not signer data or model quality tests.
function frame(t = 0) {
  const raw = Array(1662).fill(0);
  raw.splice(1448, 4, .25, .25, .5, .75);
  raw.splice(1452, 4, .75, .25, -.25, .5);
  raw.splice(1536, 3, .25, .5, .25);
  raw.splice(1599, 3, .75 + t / 2, 0, -.125);
  raw.splice(33 * 3, 3, .50, .125, .25);
  return raw;
}

test('the research namespace and weight-free graph are pinned independently', () => {
  const bytes = fs.readFileSync(path.join(__dirname, '../public/research/uzsl.graph'));
  assert.ok(bytes.length < 100000);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), spec.graphSha256);
  assert.equal(spec.sha256, 'a92f6bab76a7f6021c8bff3f7c3c3c2a1854c34a346c1a0c510134cbd545508d');
  assert.equal(spec.labels.length, 1456);
  assert.equal(new Set(spec.labels).size, 1456);
  assert.equal(spec.labels[432], 'Rahmat');
});

test('SIGNAL to research geometry preserves pose visibility and reverses hand slot order', () => {
  const row = normalizeFrame(frame());
  assert.equal(row.length, 300);
  assert.deepEqual([...row.slice(44, 48)], [-.5, 0, 1, .75]);
  assert.deepEqual([...row.slice(132, 135)], [.5, -.5, -.25]);
  assert.deepEqual([...row.slice(195, 198)], [-.5, .5, .5]);
  assert.deepEqual([...row.slice(258, 261)], [0, -.25, .5]);
  assert.throws(() => normalizeFrame([1, 2]));
  assert.throws(() => normalizeFrame(frame().fill(Infinity)));
});

test('interpolates hand gaps, preserves endpoints, scales deltas and rejects empty input', () => {
  const frames = Array.from({length: 60}, (_, i) => normalizeFrame(frame(i)));
  frames[3].fill(NaN, 132, 195);
  frames[4].fill(NaN, 132, 195);
  for (const row of frames) row.fill(NaN, 258);
  const motion = buildMotion(frames);
  assert.equal(motion.length, 60 * 600);
  assert.equal(motion[132], .5);
  assert.equal(motion[432], 0);
  assert.equal(motion[600 * 3 + 132], 3.5);
  assert.equal(motion[600 * 4 + 432], 3);
  assert.equal(motion[600 * 59 + 132], 59.5);
  assert.equal(motion[258], 0);
  assert.throws(() => buildMotion(frames.slice(0, 7)));
  assert.throws(() => buildMotion(Array(8).fill(normalizeFrame(Array(1662).fill(0)))));
  assert.throws(() => buildMotion(Array(301).fill(frames[0])));
});

test('top three come only from finite external logits in their own index order', () => {
  const logits = new Float32Array(1456);
  logits[432] = 10;
  logits[416] = 8;
  logits[419] = 9;
  assert.deepEqual(rankSuggestions(logits, spec.labels).map(x => x.word), ['Rahmat', 'Ota', 'Ona']);
  assert.throws(() => rankSuggestions(logits.slice(0, 50), spec.labels));
  logits[1] = NaN;
  assert.throws(() => rankSuggestions(logits, spec.labels));
});

const practice = {};
new Function('exports', ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/services/research/practice.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }
).outputText)(practice);

test('suggests only literal matches in the external checkpoint, excluding control signs', () => {
  const pilot = require('../src/data/uzslPilot.json');
  const selected = practice.pilotSuggestions(spec.labels, pilot);
  assert.deepEqual(selected.map(id => spec.labels[id]), ['Rahmat','Ona','Ota','Non','Uy','Dori','Tez yordam']);
  assert.deepEqual(practice.pilotSuggestions(['Bugun', 'Telefon', 'Rahmat!'], pilot), []);
});

test('local self-checks keep top 1, top 3, misses and unusable captures distinct', () => {
  const first = practice.emptyTrials();
  const ids = values => values.map(id => ({id}));
  const a = practice.addTrial(first, 0, ids([0, 1, 2]), 1456);
  const b = practice.addTrial(a, 0, ids([432, 1455, 0]), 1456);
  assert.deepEqual(b.last, {target: 0, rank: 3});
  const c = practice.addTrial(b, 0, ids([1, 2, 3]), 1456);
  assert.equal(c.last.rank, 0);
  const d = practice.addTrial(c, 1, null, 1456);
  assert.equal(d.last.rank, null);
  assert.deepEqual(d.totals, {scored: 3, first: 1, inThree: 2, failed: 1});
  assert.deepEqual(d.byTarget.get(0), {scored: 3, first: 1, inThree: 2, failed: 0});
  assert.deepEqual(d.byTarget.get(1), {scored: 0, first: 0, inThree: 0, failed: 1});
  assert.deepEqual(first, practice.emptyTrials());
  assert.equal(a.totals.scored, 1);
  for (const bad of [[1, 2], [1, 1, 2], [-1, 2, 3], [1, 2, 1456]]) {
    assert.throws(() => practice.addTrial(first, 0, ids(bad), 1456));
  }
  assert.throws(() => practice.addTrial(first, 1.5, ids([1, 2, 3]), 1456));
});
