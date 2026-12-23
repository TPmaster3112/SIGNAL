const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const baseline = require('../src/data/uzslBaseline.json').labels;
const layout = require('../src/data/uzslClipLayout.json');

function load(name, imports = {}, fetch = () => { throw new Error('Unexpected network'); }) {
  const file = path.join(__dirname, '../src/services', name + '.ts');
  const src = fs.readFileSync(file, 'utf8').replace('import.meta.env', '({VITE_UZSL_API_URL:"https://api.example"})');
  const result = {};
  new Function('exports','require','fetch',ts.transpileModule(src, {
    compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020 }
  }).outputText)(result,key => imports[key],fetch);
  return result;
}
const api = fetch => load('uzslRemoteClip', {
  '../data/uzslClipLayout.json': {default:layout},
  './uzslInference': load('uzslInference'),
  './uzslClip': require('../scripts/load_clip.cjs'),
}, fetch);
const info = {
  format:layout.format, layoutSha256:layout.layoutSha256, modelKey:'a'.repeat(64),
  modelVersion:'baseline-50', language:'uzsl', sequenceFrames:32, classes:50, classIds:baseline,
};
const makeFrames = (count=8) => Array.from({length:count}, (_, i) => ({
  timestampMs:i*100, landmarks: Array.from({length:1662},(_,j)=>(j+i)/2048),
}));

test('a clip carries only timer ticks and the immutable model X/Y columns', () => {
  const {packClip} = api();
  const frames = makeFrames(30);
  const buf = packClip(frames);
  assert.equal(buf.byteLength,28440);
  assert.equal(new Set(layout.xOffsets).size,118);
  const v = new DataView(buf);
  let pos = 0;
  for (const f of frames) {
    assert.equal(v.getUint32(pos,true),f.timestampMs);
    pos+=4;
    for (const x of layout.xOffsets) {
      assert.ok(x % 3 === 0 && ((x>=0 && x<1404) || (x>=1536 && x<=1659)));
      assert.equal(v.getFloat32(pos,true),f.landmarks[x]);
      assert.equal(v.getFloat32(pos+4,true),f.landmarks[x+1]);
      pos+=8;
    }
    // Pose, omitted face points and depth must not change the transmitted bytes.
    f.landmarks[9] = .72;
    f.landmarks[1448] = .46;
    for (const x of layout.xOffsets) f.landmarks[x+2] = -.6;
  }
  assert.equal(pos,buf.byteLength);
  assert.deepEqual(packClip(frames),buf);
});

test('quality, one timer, and visible hand XY are checked before confirmation', () => {
  const {packClip} = api();
  for (const n of [7,31]) assert.throws(()=>packClip(makeFrames(n)));
  const late = makeFrames();
  late.at(-1).timestampMs = 3001;
  assert.throws(()=>packClip(late));
  const bad = makeFrames();
  bad[0].landmarks.fill(0,1536);
  bad[0].landmarks[1538] = .5;
  assert.throws(()=>packClip(bad),/руки/);
  assert.equal(packClip(makeFrames()).byteLength,8*948);
});

test('layout, model version, baseline order, output count and distinct ranks are bound to the session', () => {
  const {clipContract,clipRanks} = api();
  for (const change of [{classIds:[...baseline].reverse()},{sequenceFrames:16},{format:'bad'},
                       {modelKey:null},{layoutSha256:'0'.repeat(64)},{classes:51}]) {
    assert.throws(()=>clipContract({...info,...change}));
  }
  const ref = clipContract(info);
  const extended = clipContract({...info, modelVersion:'expanded', modelKey:'b'.repeat(64),
    classes:51, classIds:[...baseline,'test_only']});
  const result = {indices:[50,3,0],modelKey:extended.modelKey};
  assert.deepEqual(clipRanks(result,extended),result.indices);
  assert.throws(()=>clipRanks(result,ref));
  for (const indices of [[-1,2,3],[50,0,1],[0,0,1],[null,1,2],[.5,1,2],[1,2,3,4],[]]) {
    assert.throws(()=>clipRanks({indices,modelKey:ref.modelKey},ref));
  }
});

test('session lookup uploads nothing, then exactly one request with no redirects, credentials or target', async () => {
  const calls = [];
  const {fetchClipContract,submitClip,packClip} = api(async (url,options) => {
    calls.push({url,...options});
    return {ok:true,status:200,json:async()=>calls.length===1?info:{modelKey:info.modelKey,indices:[1,2,3]}};
  });
  const controller = new AbortController();
  const contract = await fetchClipContract(controller.signal);
  assert.equal(calls.length,1);
  assert.equal(calls[0].method,'GET');
  assert.equal(calls[0].body,undefined);
  const bytes = packClip(makeFrames());
  assert.deepEqual(await submitClip(controller.signal,contract,bytes),[1,2,3]);
  for (const call of calls) {
    assert.equal(call.url,'https://api.example/api/clip');
    assert.equal(call.credentials,'omit');
    assert.equal(call.redirect,'error');
    assert.equal(call.referrerPolicy,'no-referrer');
    assert.equal(call.cache,'no-store');
  }
  assert.equal(calls[1].method,'POST');
  assert.deepEqual(calls[1].headers,{'X-Signal-Model':info.modelKey,'Content-Type':'application/octet-stream'});
  assert.equal(calls[1].body,bytes);
  controller.abort();
  await assert.rejects(submitClip(controller.signal,contract,bytes));
  assert.equal(calls.length,2);
});

test('a stale model or an interrupted request never retries', async () => {
  let attempts = 0;
  const {clipContract,submitClip,packClip} = api(async (_url, options) => {
    if (++attempts === 1) return {ok:false,status:409};
    return new Promise((_,reject) => options.signal.addEventListener('abort',()=>reject(new Error('aborted'))));
  });
  const controller = new AbortController();
  const submit = () => submitClip(controller.signal,clipContract(info),packClip(makeFrames()));
  await assert.rejects(submit(), /изменилась/);
  const aborted = submit();
  controller.abort();
  await assert.rejects(aborted);
  assert.equal(attempts,2);
});
