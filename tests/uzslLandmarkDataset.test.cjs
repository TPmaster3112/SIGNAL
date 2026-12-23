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

function isolatedDraft() {
  const [recording] = fixture().utterances;
  recording.segments = [{ kind: 'sign', gloss: 'test_only', startFrame: 0, endFrame: 16, definitionSha256: 'e'.repeat(64) }];
  recording.purpose = 'research-evaluation';
  recording.frames.forEach((frame, i) => frame.timestampMs += i > 5 ? 271 : 30);
  return recording;
}

test('isolated sign selection keeps the source, relative time, definition and purpose intact', () => {
  const draft = isolatedDraft();
  const untouched = structuredClone(draft);
  const cut = loaded.exports.selectSignFrames(draft, { startFrame: 2, endFrame: 11 });
  assert.deepEqual(draft, untouched);
  assert.notEqual(cut, draft);
  assert.equal(cut.frames.length, 9);
  assert.deepEqual(cut.frames.map(f => f.timestampMs), [0,100,200,300,641,741,841,941,1041]);
  assert.deepEqual(cut.frames[8].landmarks, draft.frames[10].landmarks);
  assert.deepEqual(cut.segments, [{...draft.segments[0], startFrame: 0, endFrame: 9}]);
  assert.deepEqual({...cut, frames: draft.frames, segments: draft.segments}, draft);
  assert.deepEqual(validateUzslLandmarkDataset(buildUzslLandmarkDataset([cut])), []);
  assert.equal(loaded.exports.selectSignFrames(draft, {startFrame: 0, endFrame: 16}).frames.length, 16);
});

test('selection refuses invalid indices, damaged timing, ambiguous segments and authorized records', () => {
  const cut = (draft, startFrame = 0, endFrame = 16) => loaded.exports.selectSignFrames(draft, {startFrame, endFrame});
  for (const [a,b] of [[-1,12],[1.5,13],[0,17],[0,7],[9,9],[NaN,8],[1,Infinity],[15,2]]) {
    assert.throws(() => cut(isolatedDraft(), a,b), /кадр/);
  }
  assert.throws(() => cut(fixture().utterances[0]), /одного/);
  for (const mutate of [
    d=>d.segments[0].kind='transition', d=>d.segments[0].startFrame=1, d=>d.segments[0].endFrame=15,
    d=>d.permissionId='reviewed', d=>d.consentRecordId='reviewed', d=>d.sourceId='reviewed',
    d=>d.consentConfirmed=false, d=>d.boundaryMethod='automatic', d=>d.frames[4].timestampMs=0,
    d=>d.frames[0].timestampMs=-1, d=>d.frames[3].landmarks[1599]=NaN
  ]) {
    const draft=isolatedDraft();
    mutate(draft);
    assert.throws(() => cut(draft));
  }
});

test('a clean part of an isolated gesture can be saved when the lead-in loses the hands', () => {
  const draft=isolatedDraft();
  for (const f of draft.frames.slice(0,6)) { f.handCount=0; f.landmarks.fill(0,1536); }
  const cut = (startFrame, endFrame) => loaded.exports.selectSignFrames(draft, {startFrame, endFrame});
  assert.throws(()=>cut(0,16), /75%/);
  assert.throws(()=>cut(5,13), /8/);
  assert.equal(cut(3,15).frames.length, 12);
  assert.equal(cut(6,14).frames.length, 8);
  assert.equal(draft.frames.length, 16);
});

test('each training sign must have the face center, independent evaluation keeps attempts', () => {
  const data=fixture();
  const [item]=data.utterances;
  for (const f of item.frames.slice(8)) f.landmarks.splice(51,3,0,1e-50,1);
  assert.match(validateUzslLandmarkDataset(data).join(' '),/segments\[1\].*landmark 17/);
  item.purpose='research-evaluation';
  assert.deepEqual(validateUzslLandmarkDataset(data),[]);
  item.purpose='collection';
  item.frames[14].landmarks[52]=.2;
  assert.deepEqual(validateUzslLandmarkDataset(data),[]);
  item.frames[14].landmarks[52]=0;
  item.segments=[{...item.segments[0],endFrame:16}];
  assert.throws(()=>loaded.exports.selectSignFrames(item,{startFrame:8,endFrame:16}),/лица/);
});

test('long or irregularly spaced signs cannot lose their entire reference during sampling', () => {
  const data=fixture(), item=data.utterances[0];
  item.frames=Array.from({length:300},(_,i)=>({...item.frames[0],timestampMs:100*i,landmarks:[...item.frames[0].landmarks]}));
  item.segments=[{...item.segments[0],endFrame:300}];
  for(const f of item.frames) f.landmarks.fill(0,51,53);
  item.frames[1].landmarks[52]=.3;
  assert.match(validateUzslLandmarkDataset(data).join(' '), /landmark 17/);
  item.frames[10].landmarks[52]=.3;
  assert.deepEqual(validateUzslLandmarkDataset(data),[]);
});

test('hand counts follow x/y used by the recognizer, without depth or float32 underflow',()=>{
  const data=fixture();
  const v=data.utterances[0].frames[0].landmarks;
  v.fill(0,1536);
  v[1538]=.2;v[1598]=.2;v[1601]=.6;v[1661]=.3;v[1660]=1e-70;
  assert.equal(loaded.exports.handSlotCount(v),0);
  assert.match(validateUzslLandmarkDataset(data).join(' '),/handCount conflicts/);
  v[1597]=.2;v[1599]=.3;
  assert.equal(loaded.exports.handSlotCount(v),2);
  assert.deepEqual(validateUzslLandmarkDataset(data),[]);
});

test('baseline evaluation is a separate non-training consent scope, not research evaluation', () => {
  const dataset = fixture();
  dataset.utterances[0].purpose = 'baseline-evaluation';
  for (const frame of dataset.utterances[0].frames) frame.landmarks.splice(51,2,0,0);
  assert.deepEqual(validateUzslLandmarkDataset(dataset), []);
  const mixed = structuredClone(dataset);
  mixed.utterances.push({...fixture().utterances[0], id:'other', purpose:'research-evaluation'});
  assert.match(validateUzslLandmarkDataset(mixed).join(' '),/purpose/);
  const report=generateUzslDatasetReadinessReport(dataset);
  assert.ok(report.blockingReasons.some(reason=>/never enter training/.test(reason)));
});
