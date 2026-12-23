const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname,'../src/services/handTracking.ts'),'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function environment({load=false}={}) {
  const callbacks = new Map(), timers = new Map(), engines = [], pending = [], api = {};
  let id = 0, notify, clock, script;
  class Holistic {
    constructor() { this.resets=0; this.closed=false; engines.push(this); }
    setOptions() {}
    onResults(callback) { notify = this.emit = callback; }
    reset() { this.resets++; }
    async close() { this.closed=true; }
    async send() { return new Promise((resolve, reject) => pending.push({resolve, reject})); }
  }
  const browser=load ? {} : {Holistic};
  const document=load ? {
    head:{appendChild:node=>{script=node;}},
    getElementById:()=>script,
    createElement:()=>({dataset:{}, remove(){if(script===this)script=null;}}),
  } : {getElementById:()=>({dataset:{loaded:'true'}})};
  new Function('exports','window','document','requestAnimationFrame','cancelAnimationFrame','HTMLMediaElement','setTimeout','clearTimeout','performance',compiled)(
    api,browser,document,
    handler=>{callbacks.set(++id,handler);return id;},key=>callbacks.delete(key),{HAVE_CURRENT_DATA:2},
    (fn,ms)=>{ timers.set(++id,{fn,ms}); return id; }, key=>timers.delete(key),
    {now:()=>clock ?? performance.now()}
  );
  return {
    tracker:api.handTrackingService, callbacks, pending, timers, engines, notify:(result={})=>notify(result),
    time:value=>{clock=value;}, script:()=>script, install:()=>{browser.Holistic=Holistic;},
    next:()=>{const [key,callback]=[...callbacks][0];callbacks.delete(key);callback();},
  };
}

test('late tracker completion after stop does not deliver results or duplicate the next render loop', async () => {
  for (const fail of [false,true]) {
    const {tracker,callbacks,pending,notify,next}=environment();
    const results=[];
    tracker.subscribe(state=>{ if(state.result) results.push(state.result); });
    await tracker.start({readyState:3});
    next();
    tracker.stop();
    await tracker.start({readyState:3});
    assert.equal(callbacks.size,1);
    notify();
    if(fail) pending[0].reject(new Error('previous session'));
    else pending[0].resolve();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(tracker.getState().state,'tracking');
    assert.equal(results.length,0);
    assert.equal(callbacks.size,1);
    next();
    notify();
    assert.equal(results.length,1);
    assert.equal(results[0].signVector.length,1662);
    tracker.stop();
    pending[1].resolve();
    await new Promise(resolve=>setImmediate(resolve));
    notify();
    assert.equal(results.length,1);
    assert.equal(callbacks.size,0);
  }
});

test('camera stopped during async initialization stays off',async()=>{
  const {tracker,callbacks}=environment();
  const starting=tracker.start({readyState:3});
  tracker.stop();
  assert.equal(await starting,false);
  assert.equal(tracker.getState().result,null);
  assert.equal(callbacks.size,0);
});

function hand(x) {
  return Array.from({ length: 21 }, (_, i) => ({ x: x + i / 100, y: .3, z: -.2 }));
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('the visible hand count and raw right/left slots agree for missing or broken hands', async () => {
  const {tracker, pending, notify, next} = environment();
  await tracker.start({ readyState: 3 });
  const left = hand(.5), right = hand(.25);
  const sparse = right.slice();
  delete sparse[7];
  for (const malformed of [[], right.slice(0,20), sparse, right.concat(right[0]),
    right.map(p=>({...p,y:NaN})), right.map(p=>({...p,z:1e80})),
    Array(21).fill({x:0,y:0,z:0}), undefined]) {
    next();
    notify({leftHandLandmarks:left, rightHandLandmarks:malformed});
    const {result}=tracker.getState();
    assert.equal(result.hands.length,1);
    assert.equal(result.hands[0].handedness,'Left');
    assert.ok(result.signVector.slice(1536,1599).every(n => n===0));
    assert.equal(result.signVector[1599],.5);
    pending.at(-1).resolve();
    await flush();
  }
  next();
  notify({leftHandLandmarks:left,rightHandLandmarks:right});
  const {result} = tracker.getState();
  assert.equal(result.hands.length,2);
  assert.equal(result.signVector[1536],.25);
  assert.equal(result.signVector[1599],.5);
  pending.at(-1).resolve();
  tracker.stop();
});

test('tracker failures clear previous landmarks and never emit them twice', async () => {
  const {tracker, pending, notify, next} = environment();
  const seen=[];
  tracker.subscribe(s => {if (s.result) seen.push(s.result.timestamp);});
  await tracker.start({readyState:3});
  next();
  notify({leftHandLandmarks:hand(.4)});
  notify({leftHandLandmarks:hand(.4)});
  pending[0].resolve();
  await flush();
  next();
  pending[1].reject(new Error("tracker interrupted"));
  await flush();
  assert.equal(tracker.getState().state, 'error');
  assert.equal(tracker.getState().result, null);
  assert.equal(seen.length,1);
});

test('decoded video callbacks supersede display refresh and are cancelled on stop', async () => {
  const {tracker,callbacks,pending,notify}=environment();
  let available, cancelled;
  const video = { readyState:3,
    requestVideoFrameCallback(fn) { available=fn; return 91; },
    cancelVideoFrameCallback(id) { cancelled=id; },
  };
  await tracker.start(video);
  assert.equal(callbacks.size,0);
  available();
  notify();
  pending[0].resolve();
  await flush();
  tracker.stop();
  assert.equal(cancelled,91);
  available();
  assert.equal(pending.length,1);
});

test('fallback animation frames cannot sample a stalled video repeatedly',async()=> {
  const {tracker,pending,notify,next}=environment();
  const video={readyState:3,currentTime:0};
  await tracker.start(video);
  next();
  notify();
  pending[0].resolve();
  await flush();
  next();
  assert.equal(pending.length,1);
  video.currentTime=.1;
  next();
  assert.equal(pending.length,2);
  tracker.stop();
  pending[1].resolve();
});

function loadCamera(getUserMedia) {
  const file = fs.readFileSync(path.join(__dirname,'../src/services/camera.ts'),'utf8');
  const code = ts.transpileModule(file, {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
  }).outputText;
  const api={};
  new Function('exports','navigator',code)(api,{mediaDevices:{getUserMedia}});
  return api.cameraService;
}

function mockStream() {
  const track = { ended:false, stop() { this.ended=true; }, getSettings:()=>({deviceId:'preferred'}),
    addEventListener(){} };
  return {track,getTracks:()=>[track],getVideoTracks:()=>[track]};
}

test('selecting a camera is a tab preference and never acquires a stream on its own',async()=>{
  const calls=[];
  const camera=loadCamera(async constraints=>{calls.push(constraints); return mockStream();});
  camera.setPreferredDevice('preferred');
  assert.equal(camera.getPreferredDevice(),'preferred');
  assert.equal(calls.length,0);
  const stream=await camera.start();
  assert.deepEqual(calls[0].video.deviceId,{exact:'preferred'});
  assert.equal(calls[0].audio,false);
  camera.stop();
  assert.equal(stream.track.ended,true);
  await camera.start('second');
  assert.deepEqual(calls[1].video.deviceId,{exact:'second'});
  camera.stop();
  camera.setPreferredDevice('');
  await camera.start();
  assert.equal(calls[2].video.deviceId,undefined);
  camera.stop();
});

test('a late permission reply or a broken track cannot leave the camera running',async()=>{
  let grant;
  const camera=loadCamera(()=>new Promise(resolve=>{ grant=resolve; }));
  const late=mockStream(), waiting=camera.start();
  camera.stop();
  grant(late);
  assert.equal(await waiting,null);
  assert.equal(late.track.ended,true);
  const corrupt=mockStream(), next=camera.start();
  corrupt.track.getSettings=()=>{throw new Error('missing device');};
  grant(corrupt);
  assert.equal(await next,null);
  assert.equal(corrupt.track.ended,true);
  assert.equal(camera.getState().isActive,false);
});

test('invalid pose or face coordinates cannot overflow the float32 raw vector', async () => {
  const {tracker,pending,notify,next} = environment();
  await tracker.start({readyState:3, videoWidth:1280, videoHeight:720});
  next();
  notify({faceLandmarks:[{x:1e60,y:NaN,z:.2}],poseLandmarks:[{x:.25,y:Infinity,z:-1e73,visibility:1e42}]});
  const {result}=tracker.getState();
  assert.equal(result.imageWidth,1280);
  assert.equal(result.imageHeight,720);
  assert.equal(result.hands.length,0);
  assert.ok(result.signVector.every(Number.isFinite));
  assert.deepEqual(result.signVector.slice(0,3),[0,0,Math.fround(.2)]);
  assert.deepEqual(result.signVector.slice(1404,1408),[.25,0,0,0]);
  tracker.stop();
  pending[0].resolve();
});

test('camera playback is explicit and superseded play promises cannot start a stale session', async () => {
  for (const fails of [false, true]) {
    const {tracker,callbacks}=environment();
    await tracker.initialize();
    let accept, reject;
    const player={ readyState:3,srcObject:{},play:()=>new Promise((ok,bad)=>{accept=ok;reject=bad;}) };
    const starting=tracker.start(player);
    assert.equal(typeof accept,'function');
    tracker.stop();
    assert.equal(await tracker.start({readyState:3}),true);
    if (fails) reject(new Error('aborted play'));
    else accept();
    assert.equal(await starting,false);
    assert.equal(tracker.getState().state,'tracking');
    assert.equal(callbacks.size,1);
    tracker.stop();
  }
});


test('a hung frame cannot block the next camera or deliver its coordinates into a new send', async () => {
  const {tracker,next,pending,engines,timers}=environment();
  await tracker.start({readyState:3});
  next();
  tracker.stop();
  assert.equal(timers.size,0);
  await tracker.start({readyState:3});
  next();
  assert.equal(pending.length,2);
  assert.equal(engines.length,2);
  engines[0].emit({leftHandLandmarks:hand(.4)});
  assert.equal(tracker.getState().result,null);
  pending[0].resolve();
  await flush();
  assert.equal(engines[0].closed,true);
  engines[1].emit({leftHandLandmarks:hand(.8)});
  assert.equal(tracker.getState().result.hands[0].landmarks[0].x,.8);
  pending[1].resolve();
  await flush();
  tracker.stop();
});

test('warm sessions clear temporal filters without discarding an idle tracker', async () => {
  const {tracker,next,pending,engines,notify,timers}=environment();
  await tracker.start({readyState:3});
  next();
  notify();
  pending[0].resolve();
  await flush();
  tracker.stop();
  assert.equal(timers.size,0);
  assert.equal(engines[0].resets,1);
  await tracker.start({readyState:3});
  assert.equal(engines.length,1);
  tracker.stop();
  assert.equal(engines[0].resets,1);
});

test('missing first result or stalled tracking fails closed, then a fresh engine can recover', async () => {
  for (const warm of [false,true]) {
    const {tracker,next,pending,notify,timers,engines,callbacks}=environment();
    await tracker.start({readyState:3});
    next();
    if (warm) {
      notify();
      pending[0].resolve();
      await flush();
      next();
    }
    assert.equal(timers.size,1);
    const [watchdog] = timers.values();
    assert.equal(watchdog.ms, warm ? 12000 : 60000);
    watchdog.fn();
    assert.equal(tracker.getState().state,'error');
    assert.equal(tracker.getState().result,null);
    assert.equal(timers.size,0);
    assert.equal(callbacks.size,0);
    await tracker.start({readyState:3});
    next();
    engines[0].emit({});
    pending.at(-2).reject(new Error('late'));
    await flush();
    assert.equal(tracker.getState().state,'tracking');
    assert.equal(tracker.getState().result,null);
    notify({leftHandLandmarks:hand(.5)});
    pending.at(-1).resolve();
    await flush();
    assert.equal(tracker.getState().result.hands.length,1);
    tracker.stop();
  }
});

test('a failed tracker instance is not used for the next session', async () => {
  const {tracker,next,pending,engines}=environment();
  await tracker.start({readyState:3});
  next();
  pending[0].reject(new Error('asset load failed'));
  await flush();
  assert.equal(engines[0].closed,true);
  await tracker.start({readyState:3});
  assert.equal(engines.length,2);
  tracker.stop();
});

test('a failed, stalled or empty script can be retried without reloading the tab',async()=>{
  for(const failure of ['onerror','timeout','onload']) {
    const {tracker,script,install,timers}=environment({load:true});
    const failed=tracker.start({readyState:3});
    const first=script();
    assert.equal(timers.size,1);
    const [timeout]=timers.values();
    assert.equal(timeout.ms,30000);
    if(failure==='timeout')timeout.fn();
    else first[failure]();
    assert.equal(await failed,false);
    assert.equal(tracker.getState().state,'error');
    assert.equal(timers.size,0);
    assert.equal(script(),null);
    const retry=tracker.start({readyState:3});
    assert.notEqual(script(),first);
    install();
    script().onload();
    assert.equal(await retry,true);
    tracker.stop();
    assert.equal(timers.size,0);
  }
});

test('camera resolution stays in the tab, preserves the camera and never starts a stream by itself',async()=>{
  const calls=[];
  const camera=loadCamera(async constraints=>{calls.push(constraints);return mockStream();});
  camera.setPreferredDevice('preferred');
  assert.equal(camera.getResolution(),'standard');
  for(const [index,[mode,w,h]] of [['compact',640,360],['standard',1280,720]].entries()) {
    camera.setResolution(mode);
    assert.equal(camera.getResolution(),mode);
    assert.equal(calls.length,index);
    await camera.start();
    const {video,audio}=calls[index];
    assert.equal(video.width.ideal,w);
    assert.equal(video.height.ideal,h);
    assert.equal(video.deviceId.exact,'preferred');
    assert.equal(audio,false);
    camera.stop();
  }
  camera.setResolution('compact');
  assert.equal(loadCamera(()=>{}).getResolution(),'standard');
});

test('timer estimate counts distinct usable capture times over the last three seconds',async()=>{
  const {tracker,time,next,notify,pending}=environment();
  for(const [step,frameCount,rate] of [[50,30,20],[100,30,10],[500,6,2]]) {
    await tracker.start({readyState:3});
    for(let t=0;t<=3000;t+=step) {
      time(t);
      next();
      notify();
      pending.at(-1).resolve();
      await flush();
      if(t<3000)assert.equal(tracker.getState().timerFrames,null);
    }
    assert.equal(tracker.getState().timerFrames,frameCount);
    assert.equal(tracker.getState().fps,rate);
    tracker.stop();
    assert.equal(tracker.getState().timerFrames,null);
    assert.equal(tracker.getState().fps,0);
  }
});

test('playback that never starts fails closed and cancellation clears its timer',async()=>{
  for(const cancel of [true,false]) {
    const {tracker,timers,callbacks}=environment();
    await tracker.initialize();
    const starting=tracker.start({srcObject:{},play:()=>new Promise(()=>{})});
    assert.equal(timers.size,1);
    const [timer]=timers.values();
    assert.equal(timer.ms,12000);
    if(cancel)tracker.stop();
    else timer.fn();
    assert.equal(await starting,false);
    assert.equal(timers.size,0);
    assert.equal(callbacks.size,0);
    assert.equal(tracker.getState().state,cancel?'idle':'error');
    assert.equal(await tracker.start({readyState:3}),true);
    tracker.stop();
  }
});

test('switching during a warm send reuses a responsive graph but never waits indefinitely',async()=>{
  for(const stalled of [false,true]) {
    const {tracker,timers,callbacks,engines,pending,next,notify}=environment();
    await tracker.start({readyState:3});
    next();
    notify();
    pending[0].resolve();
    await flush();
    next();
    tracker.stop();
    const starting=tracker.start({readyState:3});
    assert.equal(callbacks.size,0);
    assert.equal(timers.size,1);
    const [timer]=timers.values();
    assert.ok(timer.ms>0 && timer.ms<=1000);
    engines[0].emit({leftHandLandmarks:hand(.8)});
    if(stalled)timer.fn();
    else pending[1].resolve();
    assert.equal(await starting,true);
    assert.equal(tracker.getState().result,null);
    assert.equal(engines.length,stalled?2:1);
    assert.equal(engines[0].resets,stalled?0:1);
    assert.equal(callbacks.size,1);
    if(stalled) {
      pending[1].resolve();
      await flush();
      assert.equal(engines[0].closed,true);
    }
    next();
    notify({rightHandLandmarks:hand(.3)});
    pending[2].resolve();
    await flush();
    assert.equal(tracker.getState().result.hands[0].landmarks[0].x,.3);
    tracker.stop();
    assert.equal(timers.size,0);
  }
});

test('hand detection rejects depth-only coordinates before composing the vector',async()=>{
  const {tracker,next,notify,pending}=environment();
  await tracker.start({readyState:3});
  next();
  notify({rightHandLandmarks:hand(.2).map(p=>({...p,x:0,y:1e-70}))});
  const {result}=tracker.getState();
  assert.equal(result.hands.length,0);
  assert.ok(result.signVector.slice(1536).every(v=>v===0));
  pending.at(-1).resolve();
  tracker.stop();
});
