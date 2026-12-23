const assert = require('node:assert/strict');
const test = require('node:test');
const api = require('../scripts/load_clip.cjs');

function makeClip(length=8) {
  return Array.from({ length }, (_, i) => {
    const landmarks = Array(1662).fill(0);
    landmarks[51] = .4;
    landmarks[1599] = .5;
    const timestampMs = 20 + i * 100 + (i > 1 ? 310 : 0);
    landmarks[1600] = timestampMs / 1000;
    return {landmarks, timestampMs};
  });
}

test('clip samples the actual time range, preserving raw slot order and both endpoints', () => {
  for (const n of [8,9,19,31,32,65,300]) {
    const frames = makeClip(n);
    const x = api.clipWindow(frames);
    assert.equal(x.length,32*1662);
    assert.ok(x instanceof Float32Array);
    const start = frames[0].timestampMs, stop = frames[n-1].timestampMs;
    for (let i=0;i<32;i++) {
      assert.equal(x[i*1662+1536],0);
      assert.equal(x[i*1662+1599],.5);
      assert.ok(Math.abs(x[i*1662+1600] - (start + i*(stop-start)/31)/1000)<.000003);
    }
    assert.equal(x[1600], Math.fround(start/1000));
    assert.equal(x[31*1662+1600], Math.fround(stop/1000));
  }
});

test('clip rejects invalid timing and data without filling a window from absent hands or face', () => {
  const checked = mutate => { const x=makeClip(); mutate(x); assert.throws(()=>api.clipWindow(x)); };
  for (const n of [0,7,301]) assert.throws(()=>api.clipWindow(makeClip(n)));
  for (const timestamp of [120,119,110,-1,NaN,Infinity,220.5])
    checked(x=>x[2].timestampMs=timestamp);
  checked(x=>x[0].landmarks.length=1600);
  // A malformed frame must be rejected even if it would not be sampled.
  const many = makeClip(300);
  delete many[3].landmarks[10];
  assert.throws(()=>api.clipWindow(many));
  checked(x=>x[0].landmarks[22]=Infinity);
  checked(x=>x[0].landmarks[22]=1e50);
  checked(x=>x.forEach(f=>f.landmarks[51]=0));
  checked(x=>x[0].landmarks.fill(0,1536));
  const x=makeClip(12);
  x.slice(0,3).forEach(f=>f.landmarks.fill(0,1536));
  assert.equal(api.clipWindow(x).length,32*1662);
  x[3].landmarks.fill(0,1536);
  assert.throws(()=>api.clipWindow(x));
});

test('clip ranks only baseline indices and has no text or target input', () => {
  const logits=new Float32Array(50);
  logits[49]=2;
  logits[4]=logits[8]=1;
  assert.deepEqual(api.clipSuggestions(logits),[49,4,8]);
  assert.throws(()=>api.clipSuggestions(new Float32Array(1456)));
  logits[1]=NaN;
  assert.throws(()=>api.clipSuggestions(logits));
});

test('a face reference must reach the model after timestamp resampling and float32 conversion', () => {
  const frames = makeClip(300);
  for (const f of frames) f.landmarks.fill(0,51,53);
  frames[1].landmarks[52] = .3;
  assert.throws(() => api.clipWindow(frames), /лица/);
  frames[0].landmarks[51] = 1e-50;
  assert.throws(() => api.clipWindow(frames), /лица/);
  frames.at(-1).landmarks[52] = .3;
  assert.equal(api.clipWindow(frames).at(-1662+52),Math.fround(.3));
});

test('depth alone never counts as a visible hand in a local clip or its summary', () => {
  const frames=makeClip();
  for(const {landmarks} of frames) {
    landmarks.fill(0,1536);
    landmarks[1538]=.3;
    landmarks[1661]=.5;
    landmarks[1599]=1e-70;
  }
  assert.throws(()=>api.clipWindow(frames),/руки/);
  for(const {landmarks} of frames)landmarks[1660]=.4;
  assert.equal(api.clipStats(frames).visible,8);
  assert.equal(api.clipWindow(frames).length,32*1662);
});

test('no frames after countdown produce a useful error before reading timestamps',()=>{
  assert.throws(()=>api.clipStats([]),/8.*кадр/);
  assert.throws(()=>api.clipStats(makeClip(7)),/8.*кадр/);
});
