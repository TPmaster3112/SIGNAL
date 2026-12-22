const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const baseline = require('../uzsl-service/training/baseline_manifest.v1.json');
const pilot = require('../src/data/uzslPilot.json');
const vocabulary = require('../src/data/uzslExpandedLexicon.json');
const ids = baseline.classes.map(c => c.id);
function load(service) {
  const source = fs.readFileSync(path.join(__dirname, '../src/services', service + '.ts'), 'utf8');
  const result = {};
  new Function('exports', ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText)(result);
  return result;
}
const { pilotManifest } = load('uzslPilot');
const { validateUzslClassManifest } = load('uzslLandmarkDataset');
const { coverageRows, validateCoverage } = load('uzslCollectionCoverage');

test('pilot uses real candidate IDs and its draft cannot unlock recording', () => {
  assert.equal(pilot.length,12);
  assert.equal(pilot.filter(item => item.evaluationOnly).length,2);
  for (const item of pilot) {
    const word = vocabulary.find(candidate => candidate.id === item.id);
    assert.equal(word.recognitionStatus, 'expansion_candidate');
    assert.equal(word.latin, item.gloss);
    assert.equal(word.uzbek, item.uzbek);
  }
  const draft = pilotManifest(baseline,pilot);
  assert.deepEqual(draft.classes.slice(0,50),baseline.classes);
  assert.ok(draft.classes.slice(50).every(row => row.reviewStatus === 'pending' && !row.reviewedBy));
  assert.ok(validateUzslClassManifest(draft,ids).length > 0);
  assert.throws(()=>pilotManifest(baseline,[...pilot,pilot[0]]));
  assert.throws(()=>pilotManifest(baseline,[{...pilot[0],id:ids[0]}]));
});

test('review export includes only individual approvals and puts withheld IDs last', () => {
  const accept = { status:'approved', description:'TEST ONLY', evaluationOnly:false };
  const choices = { rahmat:{...accept,evaluationOnly:true}, ota:accept, ona:{...accept,status:'rejected'} };
  const exportFor = (updates={},reviewer='test-expert') => pilotManifest(baseline,pilot,{...choices,...updates},reviewer,false);
  const classes = exportFor();
  assert.deepEqual(classes.classes.slice(50).map(e=>e.id),['ota','rahmat']);
  assert.equal(classes.classes[51].evaluationOnly,true);
  assert.deepEqual(validateUzslClassManifest(classes,ids),[]);
  assert.throws(()=>exportFor({},''));
  assert.throws(()=>exportFor({},'REPLACE_ID'));
  assert.throws(()=>exportFor({},'test@example.org'));
  assert.throws(()=>exportFor({ota:{...accept,description:' '}}));
  assert.throws(()=>exportFor({ota:{...accept,status:'pending'}}));
  assert.equal(baseline.classes.length,50);
});

const missing = {samples:0,participants:0,samplesMissing:15,participantsMissing:3,
  bySplit:{train:0,validation:0,test:0},missingSplits:['train','validation','test'],evaluationOnly:false};
const complete = {samples:15,participants:3,samplesMissing:0,participantsMissing:0,
  bySplit:{train:7,validation:3,test:5},missingSplits:[],evaluationOnly:false};
const coverage = {schema:'signal.uzsl.collection-coverage',schemaVersion:1,coverageOnly:true,
  participantCount:3,seed:1729,splitErrors:[],classes:{ota:complete,tez_yordam:missing}};
test('aggregate report identifies actual gaps and handles small participant groups', () => {
  assert.deepEqual(validateCoverage(coverage), []);
  assert.deepEqual(coverageRows(coverage,true,'').map(([id])=>id),['tez_yordam']);
  assert.deepEqual(coverageRows(coverage,false,'Tez yordam').map(([id])=>id),['tez_yordam']);
  const partial = {...coverage,participantCount:1,splitErrors:['too few participants'],
    classes:{ota:{...missing,samples:1,participants:1,samplesMissing:14,participantsMissing:2}}};
  assert.deepEqual(validateCoverage(partial),[]);
});

test('reject participant details, approval shortcuts and internally inconsistent counts', () => {
  for(const report of [null,[],{}, {...coverage,coverageOnly:false},{...coverage,trainingEligible:true},
    {...coverage,participants:['test']}, {...coverage,classes:{ota:null}}, {...coverage,participantCount:2},
    ...[{samples:1},{participants:1},{samplesMissing:-1},{bySplit:{train:15}},{participantId:'test'},
       {missingSplits:['test']},{evaluationOnly:'yes'},{participantsMissing:1},{frames:[]}].map(change=>
      ({...coverage,classes:{ota:{...complete,...change}}}))]) {
    assert.ok(validateCoverage(report).length);
  }
});

test('manifest rejects incompatible baseline contracts, marked fixtures and unservable IDs', () => {
  for (const change of [{synthetic:true},{baselineCheckpointSha256:'bad'},
        {preprocessingContract:null},{preprocessingContract:{...baseline.preprocessingContract,sequenceFrames:16}}]) {
    assert.ok(validateUzslClassManifest({...baseline,...change},ids).length);
  }
  const proposed=pilotManifest(baseline,pilot,{rahmat:{status:'approved',evaluationOnly:false,description:'test'}},'test',false);
  proposed.classes.at(-1).id='x'.repeat(129);
  assert.ok(validateUzslClassManifest(proposed,ids).length);
});

test('import failures never echo the private contents of a JSON file or throw into the page', async () => {
  const {readAndValidateJsonFile,parseAndValidateJsonString}=load('uzslJsonIo');
  const fail=()=>{throw new Error('private-test-value');};
  const file={name:'data.json',type:'application/json',size:20,text:async ()=>'{"a":1}'};
  for(const result of [
    parseAndValidateJsonString('private-test-value',fail),
    parseAndValidateJsonString('{}',fail),
    await readAndValidateJsonFile(file,fail),
    await readAndValidateJsonFile({...file,text:fail},fail),
  ]) {
    assert.equal(result.ok,false);
    assert.ok(!JSON.stringify(result).includes('private-test-value'));
  }
});

test('versioned coverage accepts only aggregate history and explains blocked splits', () => {
  const history = {versions:2,returningParticipants:3};
  const blocked = {...coverage,history,classes:{ota:{...missing,samples:4,samplesMissing:11,participants:3,participantsMissing:0}},
    splitErrors:['Split history requires additional participants to fill empty groups']};
  assert.deepEqual(validateCoverage({...coverage,history}),[]);
  assert.deepEqual(validateCoverage(blocked),[]);
  for (const change of [{history:null}, {history:{...history,versions:0}}, {history:{...history,returningParticipants:4}},
      {history:{...history,returningParticipants:1}}, {history:{...history,participants:[]}},
      {splitErrors:['unsanitized data']}, {splitErrors:[]}, {classes:coverage.classes}]) {
    assert.ok(validateCoverage({...blocked,...change}).length);
  }
});
