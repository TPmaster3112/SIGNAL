const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const filename = path.join(__dirname, '..', 'src', 'services', 'recognition.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const recognitionModule = { exports: {} };
new Function('exports', 'require', 'module', compiled)(
  recognitionModule.exports,
  require,
  recognitionModule
);
const {
  DEFAULT_CONFIG,
  dtwDistance,
  evaluateVocabulary,
  recognizeGesture,
  resampleSequence,
  validateTrainingSample,
} = recognitionModule.exports;

function makeHand({ mirror = false } = {}) {
  return Array.from({ length: 21 }, (_, index) => {
    const x = (index % 5) * 0.04;
    const y = Math.floor(index / 5) * 0.05;
    const z = (index % 3) * 0.005;
    return mirror ? { x: 1 - x, y: 1 - y, z: -z } : { x, y, z };
  });
}

function makeSequence(hand, count = 12) {
  return Array.from({ length: count }, () => hand.map((point) => ({ ...point })));
}

function makeSamples(frames, count = 5) {
  return Array.from({ length: count }, (_, timestamp) => ({ frames, duration: 1.2, timestamp }));
}

function template(id, label, frames) {
  return { id, label, meaning: label, samples: makeSamples(frames) };
}

test('accepts a valid static handshape recording', () => {
  assert.equal(validateTrainingSample(makeSequence(makeHand())).valid, true);
});

test('tolerates an isolated malformed frame but rejects a mostly malformed sample', () => {
  const malformed = makeSequence(makeHand());
  malformed[0][0] = { x: Number.NaN, y: 0, z: 0 };
  assert.equal(validateTrainingSample(malformed).valid, true);
  assert.equal(
    recognizeGesture(
      malformed,
      [template('thanks', 'Rahmat', makeSequence(makeHand()))],
      DEFAULT_CONFIG
    ).confidence,
    'high'
  );
  const mostlyMalformed = makeSequence(makeHand()).map(() => [{ x: Number.NaN, y: 0, z: 0 }]);
  assert.equal(validateTrainingSample(mostlyMalformed).valid, false);
  assert.equal(recognizeGesture(mostlyMalformed, [], DEFAULT_CONFIG).confidence, 'unknown');
});

test('recognizes an exact trained gesture with a strong match', () => {
  const frames = makeSequence(makeHand());
  const result = recognizeGesture(frames, [template('thanks', 'Rahmat', frames)], DEFAULT_CONFIG);
  assert.equal(result.signId, 'thanks');
  assert.equal(result.confidence, 'high');
});

test('does not call indistinguishable templates a high-confidence match', () => {
  const frames = makeSequence(makeHand());
  const result = recognizeGesture(
    frames,
    [template('one', 'Birinchi', frames), template('two', 'Ikkinchi', frames)],
    DEFAULT_CONFIG
  );
  assert.equal(result.confidence, 'low');
  assert.equal(result.allScores[0].distance, result.allScores[1].distance);
});

test('rejects a clearly different handshape as unknown', () => {
  const trained = makeSequence(makeHand());
  const different = makeSequence(makeHand({ mirror: true }));
  const result = recognizeGesture(
    different,
    [template('thanks', 'Rahmat', trained)],
    DEFAULT_CONFIG
  );
  assert.equal(result.confidence, 'unknown');
  assert.equal(result.signId, null);
});

test('reports leave-one-out consistency across multiple gesture classes', () => {
  const first = makeSequence(makeHand());
  const second = makeSequence(makeHand({ mirror: true }));
  const report = evaluateVocabulary(
    [template('first', 'Birinchi', first), template('second', 'Ikkinchi', second)],
    DEFAULT_CONFIG
  );
  assert.equal(report.classes, 2);
  assert.equal(report.testedSamples, 10);
  assert.equal(report.accuracyPercent, 100);
});

test('shows ambiguity in saved-sample consistency instead of hiding it', () => {
  const frames = makeSequence(makeHand());
  const report = evaluateVocabulary(
    [template('first', 'Birinchi', frames), template('second', 'Ikkinchi', frames)],
    DEFAULT_CONFIG
  );
  assert.equal(report.accuracyPercent, 50);
});

test('handles one-frame resampling and incompatible DTW inputs safely', () => {
  assert.equal(resampleSequence([[1, 2]], 1)[0][1], 2);
  assert.deepEqual(resampleSequence([], 2), [[], []]);
  assert.equal(dtwDistance([[1, 2]], [[1]]), Infinity);
});

const { personalFrame } = recognitionModule.exports;
const shift = (hand, dx, dy) => hand.map(p => ({ ...p, x: p.x + dx, y: p.y + dy }));
function motion(direction, n = 20) {
  return Array.from({length: n}, (_, i) => shift(makeHand(), .2, .3 + direction * .35 * i / (n - 1)));
}
function pair(variant = false, gap = .35) {
  return motion(1).map((left, i) => [...left, ...shift(makeHand({mirror:variant}), gap, i / 100)]);
}

test('personal frames preserve left/right order and discard partial pairs without retaining the pose', () => {
  const left = {handedness:'Left', landmarks:makeHand()};
  const right = {handedness:'Right', landmarks:makeHand({mirror:true})};
  const frame = personalFrame([right, left]);
  assert.deepEqual(frame, [...left.landmarks, ...right.landmarks]);
  left.landmarks[0].x = 5;
  assert.notEqual(frame[0].x, 5);
  assert.deepEqual(personalFrame([right]), right.landmarks);
  assert.equal(personalFrame([right, right]), null);
  assert.equal(personalFrame([]), null);
  assert.equal(personalFrame([right, {...left, landmarks:left.landmarks.slice(1)}]), null);
});

test('same hand shape moving in opposite directions is distinguished at different speeds and positions', () => {
  const trained = [template('down', 'Down', motion(1)), template('up', 'Up', motion(-1))];
  const live = motion(-1, 15).map(hand => shift(hand, .1, .3));
  const result = recognizeGesture(live, trained);
  assert.equal(result.signId, 'up');
  assert.equal(result.confidence, 'high');
  assert.equal(evaluateVocabulary(trained).correctSamples, 10);
});

test('both hand shapes and spacing contribute, independently of absolute location and zoom', () => {
  const samples = [template('first', 'First', pair()), template('other', 'Other', pair(true)),
    template('wide', 'Wide', pair(false, .68))];
  for (const sample of samples) {
    const live = sample.samples[0].frames.map(frame => frame.map(({x,y,z}) =>
      ({x:.7*x+.25, y:.7*y-.1, z:.7*z})));
    const result = recognizeGesture(live,samples);
    assert.equal(result.signId, sample.id);
    assert.equal(result.confidence, 'high');
  }
  assert.equal(evaluateVocabulary(samples).correctSamples, 15);
});

test('single and paired templates never silently substitute for each other or pool sample counts', () => {
  const one = motion(1), two = pair();
  assert.equal(recognizeGesture(one,[template('pair','Pair',two)]).signId, null);
  assert.equal(recognizeGesture(two,[template('one','One',one)]).signId, null);
  const mixed = template('mix', 'Mix', one);
  mixed.samples[4].frames = two;
  assert.equal(recognizeGesture(one,[mixed]).signId, null);
  assert.equal(validateTrainingSample([...one, ...two]).valid, false);
  assert.equal(recognizeGesture([...one, ...two],[template('one','One',one)]).signId, null);
  const malformed = pair();
  malformed.forEach(frame => frame[40].x = NaN);
  assert.equal(validateTrainingSample(malformed).valid, false);
  assert.equal(recognizeGesture(malformed,[template('pair','Pair',two)]).signId, null);
});

test('personal capture, scoring and Talk share bounded configuration including missing storage', () => {
  const load = recognitionModule.exports.personalConfig;
  assert.deepEqual(load(), DEFAULT_CONFIG);
  assert.deepEqual(load(() => '{bad json'), DEFAULT_CONFIG);
  assert.deepEqual(load(() => '{"minSamples":99, "recognitionThreshold":0.01}'),
    {...DEFAULT_CONFIG, minSamples:20, threshold:.5});
  assert.deepEqual(load(() => '{"minSamples":3, "recognitionThreshold":0.85}'),
    {...DEFAULT_CONFIG, minSamples:3, threshold:.85});
});
