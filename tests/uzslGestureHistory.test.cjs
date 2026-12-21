const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const filename = path.join(__dirname, '..', 'src', 'services', 'uzslGestureHistory.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const gestureModule = { exports: {} };
new Function('exports', 'require', 'module', compiled)(gestureModule.exports, require, gestureModule);
const { UzslGestureHistory } = gestureModule.exports;

function prediction(name, confidence = 0.8) {
  return { prediction: name, confidence, handsVisible: true };
}

test('accepts a class after two matches in the last three results', () => {
  const history = new UzslGestureHistory(() => 1234);
  history.observe(prediction('bahor', 0.8));
  history.observe(prediction('bozor', 0.6));
  const result = history.observe(prediction('bahor', 0.9));

  assert.equal(result.accepted.prediction, 'bahor');
  assert.equal(result.accepted.confidence, 0.9);
  assert.equal(result.accepted.recognizedAt, 1234);
  assert.equal(result.accepted.ordinal, 1);
});

test('adds one word per gesture and rearms only after hand release', () => {
  const history = new UzslGestureHistory();
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  assert.equal(history.getHistory().length, 1);

  assert.equal(history.observe({ prediction: null, confidence: null, handsVisible: false }).ready, true);
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  assert.equal(history.getHistory().length, 2);
  assert.equal(history.getHistory()[1].ordinal, 2);
});

test('does not rearm for a short visibility dip, then rearms on a long-loss signal', () => {
  const history = new UzslGestureHistory();
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));

  history.observe({ prediction: null, confidence: null, handsVisible: true });
  assert.equal(history.isReady(), false);
  assert.equal(history.observe(prediction('bahor')).accepted, null);

  const longLoss = history.observe({ prediction: null, confidence: null, handsVisible: false });
  assert.equal(longLoss.ready, true);
  assert.equal(history.getHistory().length, 1);
});

test('does not accept a second class during one continuous hands-visible gesture', () => {
  const history = new UzslGestureHistory();
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  history.observe(prediction('metro'));
  history.observe(prediction('metro'));
  assert.deepEqual(history.getHistory().map((item) => item.prediction), ['bahor']);
  assert.equal(history.isReady(), false);
});

test('accepts two different gestures when the backend reports their boundary', () => {
  const history = new UzslGestureHistory();
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  history.observe({ prediction: null, confidence: null, handsVisible: false });
  history.observe(prediction('metro'));
  history.observe(prediction('metro'));
  assert.deepEqual(history.getHistory().map((item) => item.prediction), ['bahor', 'metro']);
});

test('waits for a two-of-three match before accepting a transition', () => {
  const history = new UzslGestureHistory();
  history.observe(prediction('bahor'));
  history.observe(prediction('bozor'));
  assert.equal(history.observe(prediction('metro')).accepted, null);
  assert.equal(history.getHistory().length, 0);
  assert.equal(history.observe(prediction('metro')).accepted.prediction, 'metro');
});

test('supports undo and clear without rearming a held gesture', () => {
  const history = new UzslGestureHistory();
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  history.observe({ prediction: null, confidence: null, handsVisible: false });
  history.observe(prediction('bozor'));
  history.observe(prediction('bozor'));

  assert.equal(history.getSentence((word) => word.toUpperCase()), 'BAHOR BOZOR');
  assert.deepEqual(history.undoLast().map((item) => item.prediction), ['bahor']);
  assert.deepEqual(history.clear(), []);

  history.observe(prediction('metro'));
  history.observe(prediction('metro'));
  assert.deepEqual(history.getHistory(), []);
  assert.equal(history.isReady(), false);
  history.observe({ prediction: null, confidence: null, handsVisible: false });
  history.observe(prediction('metro'));
  assert.equal(history.observe(prediction('metro')).accepted.ordinal, 1);
});

test('continuous-manual mode needs a user boundary, then accepts repeated classes after fresh smoothing', () => {
  const history = new UzslGestureHistory();
  history.setMode('continuous-manual');
  history.observe(prediction('bahor'));
  const confirmed = history.observe(prediction('bahor', 0.91));
  assert.equal(confirmed.accepted, null);
  assert.equal(confirmed.candidate.prediction, 'bahor');
  assert.equal(history.acceptCandidate().prediction, 'bahor');
  assert.equal(history.getCandidate(), null);

  history.observe(prediction('bahor'));
  history.observe(prediction('bahor', 0.88));
  assert.equal(history.acceptCandidate().prediction, 'bahor');
  assert.deepEqual(history.getHistory().map((entry) => entry.prediction), ['bahor', 'bahor']);
});

test('manual-boundary mode preserves history across phrase edits and reindexes ordinals', () => {
  const history = new UzslGestureHistory();
  history.setMode('continuous-manual');
  for (const label of ['bahor', 'metro', 'bahor']) {
    history.observe(prediction(label));
    history.observe(prediction(label));
    history.acceptCandidate();
  }
  const [first, second, third] = history.getHistory();
  history.remove(second.id);
  assert.deepEqual(history.getHistory().map((entry) => [entry.prediction, entry.ordinal]), [
    ['bahor', 1], ['bahor', 2],
  ]);
  history.clear();
  assert.deepEqual(history.getHistory(), []);
  assert.equal(history.getCandidate(), null);
  assert.ok(first.id < third.id);
});

test('clear removes a pending continuous candidate and does not silently restore old words', () => {
  const history = new UzslGestureHistory();
  history.setMode('continuous-manual');
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  assert.equal(history.getCandidate().prediction, 'bahor');
  history.clear();
  assert.equal(history.getCandidate(), null);
  assert.deepEqual(history.getHistory(), []);
  history.observe({ prediction: null, confidence: null, handsVisible: true });
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  assert.deepEqual(history.getHistory(), []);
  assert.equal(history.getCandidate(), null);
  assert.equal(history.requiresReleaseAfterClear(), true);
  history.observe({ prediction: null, confidence: null, handsVisible: false });
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  assert.equal(history.getCandidate().prediction, 'bahor');
});

test('clear during an unconfirmed isolated gesture discards it until sequence reset', () => {
  const history = new UzslGestureHistory();
  history.observe(prediction('bahor'));
  history.clear();
  history.observe(prediction('bahor'));
  assert.deepEqual(history.getHistory(), []);
  history.observe({ prediction: null, confidence: null, handsVisible: false });
  history.observe(prediction('bahor'));
  assert.equal(history.observe(prediction('bahor')).accepted.prediction, 'bahor');
});

test('reconnect discards pending smoothing candidates without clearing the phrase', () => {
  const history = new UzslGestureHistory();
  history.setMode('continuous-manual');
  history.observe(prediction('bahor'));
  history.observe(prediction('bahor'));
  history.acceptCandidate();
  history.observe(prediction('metro'));
  history.observe(prediction('metro'));
  assert.equal(history.getCandidate().prediction, 'metro');
  history.resetPending();
  assert.equal(history.getCandidate(), null);
  assert.deepEqual(history.getHistory().map((item) => item.prediction), ['bahor']);
});
