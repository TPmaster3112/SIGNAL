const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const spec = require('../src/data/uzslBaseline.json');
const source = path.resolve(__dirname, '../src/services/uzslBaselineSelfCheck.ts');
function load() {
  assert.ok(fs.existsSync(source), 'self-check service is not implemented');
  const code = ts.transpileModule(fs.readFileSync(source,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true},
  }).outputText;
  const api={};
  new Function('exports','require',code)(api,key=>{
    assert.equal(key,'../data/uzslBaseline.json');return spec;
  });
  return api;
}
test('local self-check records first, lower and missing ranks without mutating prior aggregate',()=>{
  const api=load(), empty={};
  const a=api.recordBaselineSelfCheck(empty,1,[1,3,4]);
  const b=api.recordBaselineSelfCheck(a,1,[4,1,3]);
  const c=api.recordBaselineSelfCheck(b,49,[4,3,2]);
  assert.deepEqual(empty,{});
  assert.deepEqual(a,{1:{attempts:1,top1:1,top3:1,firstAnswers:{1:1}}});
  assert.deepEqual(c,{1:{attempts:2,top1:1,top3:2,firstAnswers:{1:1,4:1}},49:{attempts:1,top1:0,top3:0,firstAnswers:{4:1}}});
});
test('untargeted or malformed ranking is never counted',()=>{
  const api=load(), counts={1:{attempts:1,top1:1,top3:1,firstAnswers:{1:1}}};
  for(const [target,ids] of [[-1,[1,2,3]],[50,[1,2,3]],[1.1,[1,2,3]],[1,[1,1,3]],[1,[1,2]],[1,[1,2,50]],[1,[1,2,2.5]]]){
    assert.equal(api.recordBaselineSelfCheck(counts,target,ids),counts);
  }
});
test('export fixes model provenance and includes aggregates only, sorted by baseline class order',()=>{
  const api=load();
  let counts=api.recordBaselineSelfCheck({},49,[1,3,49]);
  counts=api.recordBaselineSelfCheck(counts,1,[1,3,49]);
  const exported=api.baselineSelfCheckReport(counts);
  assert.deepEqual(exported,{
    schema:'signal.uzsl.baseline-self-check.v1',scope:'self-reported-local-only',independentEvaluation:false,
    modelSha256:spec.sha256,graphSha256:spec.graphSha256,
    totals:{attempts:2,top1:1,top3:2},
    classes:[{classId:spec.labels[1],attempts:1,top1:1,top3:1,firstAnswers:[{classId:spec.labels[1],count:1}]},{classId:spec.labels[49],attempts:1,top1:0,top3:1,firstAnswers:[{classId:spec.labels[1],count:1}]}],
  });
  assert.deepEqual(api.baselineSelfCheckReport({}).totals,{attempts:0,top1:0,top3:0});
});
test('import merges compatible reports, rejects duplicates including reordered classes, and never identifies participants',()=>{
  const api=load();
  let x=api.recordBaselineSelfCheck({},1,[1,2,3]);
  x=api.recordBaselineSelfCheck(x,2,[1,2,3]);
  const first=api.baselineSelfCheckReport(x);
  const second=api.baselineSelfCheckReport(api.recordBaselineSelfCheck({},1,[2,1,3]));
  const a=api.importBaselineSelfCheckReport([],first);
  assert.equal(a.length,1);
  assert.throws(()=>api.importBaselineSelfCheckReport(a,{...first,classes:[...first.classes].reverse()}),/повтор/i);
  const b=api.importBaselineSelfCheckReport(a,second);
  const merged=api.mergeBaselineSelfChecks(b);
  assert.deepEqual(merged.totals,{attempts:3,top1:1,top3:3});
  assert.deepEqual(merged.classes[0].firstAnswers,[{classId:spec.labels[1],count:1},{classId:spec.labels[2],count:1}]);
  assert.equal(b.length,2);
});
test('import rejects foreign hashes, unknown keys/raw coordinates, inconsistent totals and first answers, duplicate or invalid classes',()=>{
  const api=load();
  const good=api.baselineSelfCheckReport(api.recordBaselineSelfCheck({},1,[1,2,3]));
  const changes=[
    v=>{v.modelSha256='0'.repeat(64)},v=>{v.graphSha256='0'.repeat(64)},
    v=>{v.frames=[]},v=>{v.classes[0].landmarks=[]},
    v=>{v.independentEvaluation=true},v=>{v.totals.attempts++},
    v=>{v.classes[0].firstAnswers[0].count=2},v=>{v.classes[0].top1=0},
    v=>{v.classes[0].top3=2},v=>{v.classes.push(v.classes[0])},
    v=>{v.classes[0].classId='unknown'},v=>{v.classes[0].firstAnswers[0].classId='unknown'},
    v=>{v.classes[0].firstAnswers.push(v.classes[0].firstAnswers[0])},
    v=>{v.classes[0].attempts=10001},v=>{v.classes[0].attempts=1.5},
  ];
  for(const change of changes){const x=structuredClone(good);change(x);assert.throws(()=>api.importBaselineSelfCheckReport([],x));}
  assert.throws(()=>api.importBaselineSelfCheckReport([],api.baselineSelfCheckReport({})));
});
