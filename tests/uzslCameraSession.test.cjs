const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname,'../src/services/handTracking.ts'),'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function environment() {
  const callbacks = new Map(), pending = [], api = {};
  let id = 0, notify;
  class Holistic {
    setOptions() {}
    onResults(callback) { notify = callback; }
    async send() { return new Promise((resolve, reject) => pending.push({resolve, reject})); }
  }
  new Function('exports','window','document','requestAnimationFrame','cancelAnimationFrame','HTMLMediaElement',compiled)(
    api,{Holistic},{getElementById:()=>({dataset:{loaded:'true'}})},
    handler=>{callbacks.set(++id,handler);return id;},key=>callbacks.delete(key),{HAVE_CURRENT_DATA:2}
  );
  return {
    tracker:api.handTrackingService, callbacks, pending, notify:()=>notify({}),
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
