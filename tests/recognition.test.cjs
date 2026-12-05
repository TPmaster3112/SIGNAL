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
