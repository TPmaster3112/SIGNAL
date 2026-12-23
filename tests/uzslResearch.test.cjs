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

const reports = {};
new Function('exports', ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/services/research/report.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }
).outputText)(reports);

test('research viewer rejects changed counts, different models, raw fields and promotion flags', () => {
  const digest = createHash('sha256').update(JSON.stringify(spec.labels)).digest('hex');
  const check = value => reports.validateResearchReport(value, spec, digest);
  const row = {
    outputIndex:432, word:'Rahmat', participants:1, attempted:2, scored:1, unusable:1,
    hitsAtOne:0, hitsAtThree:1, precision:null, recall:0, f1:0, topThreeRate:1,
    firstChoices:[{outputIndex:0, word:spec.labels[0], count:1}],
  };
  const report = {
    schema:'signal.uzsl.research-evaluation', schemaVersion:1, scope:'isolated_research_signs',
    checkpointSha256:spec.sha256, graphSha256:spec.graphSha256, outputLabelsSha256:digest,
    reviewSha256:'a'.repeat(64), preprocessingSha256:'b'.repeat(64), workerSha256:'c'.repeat(64),
    trainingPermitted:false, promotionPermitted:false, participants:1, participantsWithScoredKnownSigns:1,
    knownScored:1, unusable:1, hitsAtOne:0, hitsAtThree:1, topOneRate:0, topThreeRate:1,
    participantMeanTopOneRate:0, participantMeanTopThreeRate:1, outsideCatalogScored:0,
    automaticUnknownRejection:false, outsideCatalogWithSuggestions:0, perClass:{fixture:row},
  };
  assert.deepEqual(check(report), []);
  for (const update of [{checkpointSha256:digest},{knownScored:2},{topOneRate:1},{participants:0},
                        {trainingPermitted:true},{promotionPermitted:true},{utterances:[]},{perClass:null}]) {
    assert.ok(check({...report,...update}).length);
  }
  for (const update of [{word:'Ona'},{attempted:5},{hitsAtOne:1},{precision:1},{frames:[]},
                        {participantId:'example'},{firstChoices:[null]}]) {
    assert.ok(check({...report,perClass:{fixture:{...row,...update}}}).length);
  }
});

test('practice counts directed top-one substitutions only, preserving previous sessions', () => {
  const add = (old, target, ...ids) => practice.addTrial(old, target,
    ids.length ? ids.map(id => ({id})) : null, 6);
  let trials = add(practice.emptyTrials(), 0, 1, 0, 2);
  const original = trials;
  trials = add(trials, 0, 1, 2, 3);
  trials = add(trials, 1, 0, 1, 2);
  trials = add(trials, 0, 0, 2, 3);
  trials = add(trials, 0);
  assert.deepEqual(practice.substitutions(original), [{target:0, predicted:1, count:1}]);
  assert.deepEqual(practice.substitutions(trials), [
    {target:0, predicted:1, count:2}, {target:1, predicted:0, count:1},
  ]);
  assert.deepEqual(practice.substitutions(practice.emptyTrials()), []);
});

test('pilot rotates through least sampled targets, caps repeats and excludes failures', () => {
  let trials = practice.emptyTrials();
  const progress = () => practice.pilotProgress(trials, [2, 0]);
  const add = id => { trials = practice.addTrial(trials, id, [{id:0},{id:1},{id:2}], 3); };
  trials = practice.addTrial(trials, 2, null, 3);
  add(1);
  assert.deepEqual(progress(), {completed:0, total:6, next:2});
  add(2);
  assert.equal(progress().next, 0);
  add(0);
  assert.equal(progress().next, 2);
  add(0); add(0); add(0);
  assert.deepEqual(progress(), {completed:4, total:6, next:2});
  add(2); add(2);
  assert.deepEqual(progress(), {completed:6, total:6, next:null});
});

test('research capture requires a usable shoulder reference, not just any pose point', () => {
  const ok = normalizeFrame(frame());
  const partial = frame();
  partial.fill(0, 1448, 1456);
  partial[1404] = .5;
  const bad = normalizeFrame(partial);
  const tiny = frame();
  tiny[1452] = .28;
  const shortSpan = normalizeFrame(tiny);
  const atLimit = [...Array(6).fill(ok), bad, shortSpan];
  assert.deepEqual(api.motionQuality(atLimit), {frames: 8, visible: 8, shoulders: 6, issue: null});
  assert.equal(buildMotion(atLimit).length, 36000);
  const insufficient = [...atLimit, bad];
  assert.equal(api.motionQuality(insufficient).issue, 'shoulders');
  assert.throws(() => buildMotion(insufficient), /плеч/);
  assert.equal(api.motionQuality([]).issue, 'length');
  assert.equal(api.motionQuality(Array(301).fill(ok)).issue, 'length');
});

test('research quality counts either hand once per frame without rounding the 75 percent gate', () => {
  const left = normalizeFrame(frame().fill(0, 1536, 1599));
  const right = normalizeFrame(frame().fill(0, 1599));
  const missing = normalizeFrame(frame().fill(0, 1536));
  const atLimit = [...Array(5).fill(left), ...Array(4).fill(right), ...Array(3).fill(missing)];
  assert.deepEqual(api.motionQuality(atLimit), {frames:12, visible:9, shoulders:12, issue:null});
  assert.equal(api.motionQuality([...atLimit, missing]).issue, 'hands');
  assert.equal(api.motionQuality([...Array(7).fill(left), missing]).issue, 'hands');
  assert.throws(() => buildMotion([...atLimit, missing]), /Руки/);
});

test('baseline independent report verifies coverage, both accuracy denominators and model separation', () => {
  const base = require('../src/data/uzslBaseline.json');
  const digest = createHash('sha256').update(JSON.stringify(base.labels)).digest('hex');
  const report = {
    schema:'signal.uzsl.baseline-evaluation', schemaVersion:1, scope:'isolated_baseline_signs',
    checkpointSha256:base.sha256, graphSha256:base.graphSha256, outputLabelsSha256:digest,
    reviewSha256:'a'.repeat(64), preprocessingSha256:'b'.repeat(64), workerSha256:'c'.repeat(64),
    trainingPermitted:false, promotionPermitted:false, participants:1,participantsWithScoredKnownSigns:1,
    knownScored:1,unusable:1,hitsAtOne:1,hitsAtThree:1,topOneRate:1,topThreeRate:1,
    participantMeanTopOneRate:1,participantMeanTopThreeRate:1,outsideCatalogScored:0,
    automaticUnknownRejection:false,outsideCatalogWithSuggestions:0, perClass:{
      bahor:{outputIndex:1,word:'bahor',participants:1,attempted:2,scored:1,unusable:1,
        hitsAtOne:1,hitsAtThree:1,precision:1,recall:1,f1:1,topThreeRate:1,
        firstChoices:[{outputIndex:1,word:'bahor',count:1}]}
    },
    knownAttempted:2, knownUnusable:1, endToEndTopOneRate:.5, endToEndTopThreeRate:.5,
    coveredBaselineClasses:1, baselineClassCount:50,
  };
  const check = value => reports.validateBaselineReport(value, base, digest);
  assert.deepEqual(check(report), []);
  assert.ok(reports.validateResearchReport(report,base,digest).length);
  for (const update of [{knownAttempted:1},{knownUnusable:0},{endToEndTopOneRate:1},{endToEndTopThreeRate:1},
      {coveredBaselineClasses:2},{baselineClassCount:1456},{checkpointSha256:spec.sha256},
      {schema:'signal.uzsl.research-evaluation'},{frames:[]},{trainingPermitted:true}]) {
    assert.ok(check({...report,...update}).length);
  }
});
