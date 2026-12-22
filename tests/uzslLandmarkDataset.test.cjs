const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const filename = path.join(__dirname, '..', 'src', 'services', 'uzslLandmarkDataset.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const loaded = { exports: {} };
new Function('exports', 'require', 'module', compiled)(loaded.exports, require, loaded);
const {
  buildUzslLandmarkDataset,
  generateUzslDatasetCoverageReport,
  generateUzslDatasetReadinessReport,
  validateUzslClassManifest,
  validateUzslLandmarkDataset,
} = loaded.exports;

function fixture() {
  const frames = Array.from({ length: 16 }, (_, index) => ({
    timestampMs: index * 100,
    handCount: 2,
    landmarks: Array(1662).fill((index + 1) / 10),
  }));
  return buildUzslLandmarkDataset([{
    id: 'utterance-1', createdAt: '2026-01-01T00:00:00.000Z', language: 'uzsl',
    participantId: 'signer-001', sessionId: 'session-1', consentConfirmed: true,
    source: 'SIGNAL browser landmark recorder', boundaryMethod: 'human-marked',
    nominalSampleRateHz: 10, frames,
    segments: [{ kind: 'sign', gloss: 'bahor', startFrame: 0, endFrame: 8 }, { kind: 'sign', gloss: 'metro', startFrame: 8, endFrame: 16 }],
  }]);
}

test('accepts a complete consented landmark dataset with contiguous sign boundaries', () => {
  assert.deepEqual(validateUzslLandmarkDataset(fixture()), []);
});

test('rejects wrong vector shape, nonmonotonic timestamps, and broken segment coverage', () => {
  const dataset = fixture();
  dataset.utterances[0].frames[1].timestampMs = 0;
  dataset.utterances[0].frames[2].landmarks.pop();
  dataset.utterances[0].segments[1].startFrame = 1;
  const errors = validateUzslLandmarkDataset(dataset).join('\n');
  assert.match(errors, /strictly increasing/);
  assert.match(errors, /1662 finite numbers/);
  assert.match(errors, /contiguous frame range/);
});

test('rejects missing consent and participant provenance', () => {
  const dataset = fixture();
  dataset.utterances[0].consentConfirmed = false;
  dataset.utterances[0].participantId = '';
  const errors = validateUzslLandmarkDataset(dataset).join('\n');
  assert.match(errors, /consentConfirmed/);
  assert.match(errors, /participantId/);
});

test('rejects short signs and sequences without stable hand tracking', () => {
  const dataset = fixture();
  dataset.utterances[0].segments[0].endFrame = 7;
  assert.match(validateUzslLandmarkDataset(dataset).join('\n'), /at least 8 frames/);
  const lowVisibilityDataset = fixture();
  for (const frame of lowVisibilityDataset.utterances[0].frames.slice(0, 3)) frame.handCount = 0;
  const errors = validateUzslLandmarkDataset(lowVisibilityDataset).join('\n');
  assert.match(errors, /75% of sign frames/);
});

test('validates baseline manifest v1 and rejects reordered prefix or unapproved expanded classes', () => {
  const manifestPath = path.join(__dirname, '..', 'uzsl-service', 'training', 'baseline_manifest.v1.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const baselineIds = manifest.classes.map((c) => c.id);

  assert.deepEqual(validateUzslClassManifest(manifest, baselineIds), []);

  const reordered = structuredClone(manifest);
  [reordered.classes[0], reordered.classes[1]] = [reordered.classes[1], reordered.classes[0]];
  assert.match(validateUzslClassManifest(reordered, baselineIds).join('\n'), /exact baseline class IDs/);

  const unapprovedExpansion = structuredClone(manifest);
  unapprovedExpansion.classes.push({
    id: 'oila',
    gloss: 'Оила',
    reviewedBy: 'reviewer-1',
    reviewStatus: 'pending',
    description: '',
  });
  assert.match(
    validateUzslClassManifest(unapprovedExpansion, baselineIds).join('\n'),
    /reviewStatus="approved"/
  );
});

test('generates dataset coverage report with participant separation and class coverage', () => {
  const dataset = fixture();
  const manifest = {
    schema: 'signal.uzsl.class-manifest',
    schemaVersion: 1,
    language: 'uzsl',
    reviewedBy: 'reviewer-1',
    classes: [
      { id: 'bahor', gloss: 'Баҳор', reviewedBy: 'reviewer-1' },
      { id: 'metro', gloss: 'Метро', reviewedBy: 'reviewer-1' },
      { id: 'kitob', gloss: 'Китоб', reviewedBy: 'reviewer-1' },
    ],
  };
  const report = generateUzslDatasetCoverageReport(dataset, manifest);
  assert.equal(report.utteranceCount, 1);
  assert.equal(report.signSegmentCount, 2);
  assert.equal(report.meetsMinParticipants, false);
  assert.deepEqual(report.missingManifestClasses, ['kitob']);
  assert.equal(report.classCoverage.bahor.segmentCount, 1);
  assert.equal(report.classCoverage.bahor.handDetectionRate, 1);
});

test('generates dataset readiness report with expected samples, class balance, and provenance checks', () => {
  const dataset = fixture();
  const manifest = {
    schema: 'signal.uzsl.class-manifest',
    schemaVersion: 1,
    language: 'uzsl',
    reviewedBy: 'reviewer-1',
    classes: [
      { id: 'bahor', gloss: 'Баҳор', reviewedBy: 'reviewer-1' },
      { id: 'metro', gloss: 'Метро', reviewedBy: 'reviewer-1' },
    ],
  };
  const readiness = generateUzslDatasetReadinessReport(dataset, manifest, {
    minParticipants: 3,
    minSamplesPerClass: 15,
  });
  assert.equal(readiness.isReadyForTraining, false);
  assert.equal(readiness.expectedSampleCount, 30);
  assert.equal(readiness.observedSignSamples, 2);
  assert.equal(readiness.participantCoverage.meetsRequirement, false);
  assert.equal(readiness.landmarkShapeValidation.allFramesValidShape, true);
  assert.equal(readiness.provenanceValidation.allConsented, true);
  assert.deepEqual(readiness.classBalance.underrepresentedClasses, ['bahor', 'metro']);
});

test('browser rejects captures that cannot pass offline validation', () => {
  const row = fixture().utterances[0];
  for (const change of [{nominalSampleRateHz: 20}, {sessionId: 'name@email'}, {source: 'unknown'}]) {
    assert.ok(validateUzslLandmarkDataset(buildUzslLandmarkDataset([{...row,...change}])).length);
  }
  const data = fixture();
  data.utterances[0].frames[1].timestampMs = 70;
  data.utterances[0].frames[3].landmarks.fill(0);
  const errors = validateUzslLandmarkDataset(data).join(' ');
  assert.match(errors,/10 FPS/);
  assert.match(errors,/handCount conflicts/);
  const many = Array.from({length: 38}, (_, i) => ({...row,id: String(i)}));
  assert.match(validateUzslLandmarkDataset(buildUzslLandmarkDataset(many)).join(' '),/600/);
  assert.match(validateUzslLandmarkDataset(buildUzslLandmarkDataset([{...row,frames:Array(301).fill(row.frames[0])}])).join(' '),/300 frames/);
});

test('reviewed collection requires the full prefix, valid index and reviewer fields', () => {
  const original = require('../uzsl-service/training/baseline_manifest.v1.json');
  const ids = original.classes.map(c=>c.id);
  const check = (classes) => validateUzslClassManifest({...original,classes},ids);
  assert.ok(check(original.classes.slice(0,49)).length);
  for (const change of [{reviewedBy:42},{outputIndex:2},{reviewStatus:'rejected'},{evaluationOnly:true}]) {
    assert.ok(check([{...original.classes[0],...change},...original.classes.slice(1)]).length);
  }
  assert.equal(generateUzslDatasetReadinessReport(fixture(),undefined,
    {minParticipants:1,minSamplesPerClass:1}).isReadyForTraining,false);
});

test('recordings in one export must have the same known purpose', () => {
  const dataset = fixture();
  dataset.utterances[0].purpose = 'research-evaluation';
  assert.deepEqual(validateUzslLandmarkDataset(dataset), []);
  dataset.utterances.push({...fixture().utterances[0], id:'second', purpose:'collection'});
  assert.match(validateUzslLandmarkDataset(dataset).join(' '), /purpose/);
  dataset.utterances.length = 1;
  dataset.utterances[0].purpose = null;
  assert.match(validateUzslLandmarkDataset(dataset).join(' '), /purpose/);
});
