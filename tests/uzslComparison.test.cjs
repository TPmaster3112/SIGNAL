const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const service = {};
new Function('exports', ts.transpileModule(fs.readFileSync(
  path.join(__dirname,'../src/services/uzslComparison.ts'),'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText)(service);
const {validateComparison, comparisonRows} = service;

const base = ['bahor','yordam'];
const sha = '1'.repeat(64);
const check = value => validateComparison(value,base,sha);
const both = (predicted, accepted=predicted) => ({predicted,accepted:{...accepted}});
const score = (mean, minimum=mean) => ({mean,minimum});
const report = {
  schema:'signal.uzsl.model-comparison',schemaVersion:1,
  legacyCheckpointSha256:sha,expandedCheckpointSha256:'2'.repeat(64),
  productionConnected:false,calibrated:false,confidenceThreshold:.75,marginThreshold:.15,
  classes:{
    bahor:{group:'base',samples:2,participants:1,legacy:both({bahor:2}),expanded:both({bahor:1,ota:1},{ota:1})},
    yordam:{group:'base',samples:1,participants:1,legacy:both({bahor:1}),expanded:both({yordam:1})},
    ota:{group:'new',samples:2,participants:1,legacy:null,expanded:both({ota:2})},
    other:{group:'unknown',samples:3,participants:1,legacy:both({yordam:3},{}),expanded:both({ota:2,bahor:1},{ota:1})},
  },
  bySigner:{
    base:{participants:2,legacy:score(.5,0),expanded:score(.75,.5)},
    new:{participants:1,legacy:null,expanded:score(1)},
    unknown:{participants:1,legacy:score(1),expanded:score(2/3)},
  },
};

test('review uses all known examples for precision and distinguishes raw outputs from accepted errors',()=>{
  assert.deepEqual(check(report),[]);
  const rows = comparisonRows(report);
  const added=rows.find(r=>r.id==='ota');
  assert.equal(added.expanded.precision,2/3);
  assert.equal(added.expanded.recall,1);
  assert.equal(added.expanded.f1,4/5);
  assert.equal(added.legacy,null);
  const old=rows.find(r=>r.id==='bahor');
  assert.equal(old.legacy.precision,2/3);
  assert.equal(old.expanded.rejected,1);
  assert.deepEqual(old.expanded.errors,[['ota',1]]);
  const unknown=rows.find(r=>r.id==='other');
  assert.equal(unknown.expanded.precision,null);
  assert.equal(unknown.expanded.rejected,2);
  assert.deepEqual(unknown.expanded.errors,[['ota',1]]);
  assert.equal(unknown.legacy.rejected,3);
});

test('missing controls remain unmeasured and a comparison cannot grant approval',()=>{
  const copy=structuredClone(report);
  delete copy.classes.other;
  assert.ok(check(copy).length);
  copy.bySigner.unknown=null;
  assert.deepEqual(check(copy),[]);
  assert.ok(check({...copy,approvalStatus:'approved'}).length);
  assert.ok(check({...copy,productionConnected:true}).length);
});

test('aggregate comparison rejects unexpected fields, pseudonyms, impossible counts and foreign outputs',()=>{
  for (const change of [
    r=>r.testParticipants=['private'], r=>r.classes.ota.people=[],r=>r.classes.ota.legacy=both({bahor:2}),
    r=>r.classes.bahor.expanded.accepted.ota=2, r=>r.classes.ota.expanded.predicted={other:2},
    r=>r.classes.bahor.group='new', r=>delete r.classes.yordam,r=>r.classes.bahor.samples=0,
    r=>r.classes.ota.expanded.predicted.ota=2.1, r=>r.classes.other.participants=4,
    r=>r.classes.other.legacy.predicted={ota:3},r=>r.classes.ota.expanded.raw={},
    r=>r.bySigner.new.participants=3,r=>r.bySigner.unknown.expanded=score(1),r=>r.bySigner.base.legacy=score(.2,.5),
    r=>r.calibrated=true, r=>r.confidenceThreshold=.1,r=>r.legacyCheckpointSha256='0'.repeat(64),
    r=>r.expandedCheckpointSha256='private',r=>r.classes.ota.expanded.accepted=null,
  ]) {
    const copy=structuredClone(report);
    change(copy);
    assert.ok(check(copy).length, String(change));
  }
  for(const bad of [null,{},[],{...report,classes:[]},{...report,classes:{ota:null}}]) assert.ok(check(bad).length);
});
