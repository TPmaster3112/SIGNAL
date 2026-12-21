const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const spec = require('../src/data/uzslBaseline.json');
const baseline = require('../uzsl-service/training/baseline_manifest.v1.json');
const source = fs.readFileSync(path.join(__dirname,'../src/services/uzslBrowserStream.ts'),'utf8');
const api = {};
new Function('exports', ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText)(api);

test('pinned browser baseline and all output IDs match the production model', () => {
  const graph = fs.readFileSync(path.join(__dirname,'../public/models/baseline.graph'));
  assert.ok(graph.length < 160000);
  assert.equal(createHash('sha256').update(graph).digest('hex'), spec.graphSha256);
  assert.deepEqual(spec.labels, baseline.classes.map(x=>x.id));
  assert.equal(spec.sha256, baseline.baselineCheckpointSha256);
  assert.equal(spec.bytes, 7074663);
  assert.equal(spec.labels.length, 50);
  const logits = new Float32Array(50).fill(1000);
  assert.deepEqual(api.decodeBaseline(logits,spec.labels), {prediction:spec.labels[0], confidence:.02});
  logits[49] = 2000;
  assert.deepEqual(api.decodeBaseline(logits,spec.labels), {prediction:spec.labels[49], confidence:1});
  logits[2] = NaN;
  assert.throws(()=>api.decodeBaseline(logits,spec.labels));
  assert.throws(()=>api.decodeBaseline(new Float32Array(1456),spec.labels));
});

function mock() {
  let time = 0, releases = 0;
  const results = [], pending = [], errors = [];
  const model = {
    predict: frames => new Promise((ok,fail) => pending.push({frames,ok,fail})),
    release: async () => { releases++; },
  };
  const stream=api.streamBaseline(model,spec.labels,x=>results.push(x),err=>errors.push(err),()=>time);
  function send(count, visible=true) {
    for (let i=0; i<count; i++) {
      time+=40;
      stream.sendFrame(Array(1662).fill(time),visible);
    }
  }
  return { stream, results, errors, pending, send, releases:()=>releases };
}

test('browser uses 32-frame windows, accepts up to five absent frames, and resets on the sixth', async () => {
  const { stream, send, results, pending }=mock();
  stream.sendFrame([1,2],true);
  stream.sendFrame(Array(1662).fill(NaN),true);
  send(31);
  assert.equal(pending.length,0);
  send(1);
  assert.equal(pending[0].frames.length,32*1662);
  assert.equal(pending[0].frames[0],40);
  assert.equal(pending[0].frames.at(-1),1280);
  send(5,false);
  assert.equal(results.at(-1).bufferSize,32);
  pending[0].ok(new Float32Array(50));
  await Promise.resolve();
  assert.equal(results.at(-1).prediction,spec.labels[0]);
  send(1,false);
  assert.equal(results.at(-1).handsVisible,false);
  assert.equal(results.at(-1).bufferSize,0);
  await stream.disconnect();
});

test('late local predictions never escape reset, window replacement or session teardown', async () => {
  for (const action of ['reset','replace','close']) {
    const { stream, send, results, pending, releases }=mock();
    send(32);
    if (action==='reset') { send(6,false); send(32); }
    if (action==='replace') send(34);
    if (action==='close') await stream.disconnect();
    assert.equal(pending.length,1);
    pending[0].ok(new Float32Array(50));
    await Promise.resolve();
    assert.ok(results.every(packet=>!packet.prediction));
    if (action!=='close') assert.equal(pending.length,2);
    await stream.disconnect();
    if (pending.length===2) pending[1].ok(new Float32Array(50));
    const count = results.length;
    send(50);
    await Promise.resolve();
    assert.equal(results.length,count);
    assert.equal(releases(),1);
  }
});

test('local failure closes the stream, releases weights and never publishes an invalid class', async () => {
  const { send, results, pending, releases, errors } = mock();
  send(32);
  pending[0].ok(new Float32Array(51));
  await Promise.resolve();
  send(32);
  assert.equal(errors.length,1);
  assert.equal(releases(),1);
  assert.equal(pending.length,1);
  assert.ok(results.every(packet=>!packet.prediction));
});
