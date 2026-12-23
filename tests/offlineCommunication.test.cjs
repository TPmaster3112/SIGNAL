const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const scope='https://example.test/SIGNAL/';
function worker({online=true}={}) {
  const entry=path.join(__dirname,'../public/signal-offline-sw.js');
  assert.ok(fs.existsSync(entry),'offline service worker missing');
  const handlers={}, added=[], fetched=[], deleted=[];
  const page={body:'offline'};
  const cache={add:async req=>added.push(req.url),match:async url=>String(url)===scope+'offline.html'?page:undefined};
  const caches={open:async()=>cache,keys:async()=>['unrelated','signal-offline:'+scope+':v0'],delete:async key=>deleted.push(key)};
  const self={registration:{scope},addEventListener:(name,handler)=>handlers[name]=handler,skipWaiting:async()=>{},clients:{claim:async()=>{}}};
  vm.runInNewContext(fs.readFileSync(entry,'utf8'),{URL,Request,self,caches,fetch:async request=>{
    fetched.push(request.url); if(!online)throw Error('offline');return {body:'network'};
  }});
  function trigger(name,event={}) {
    let promise;
    handlers[name]({...event,waitUntil:p=>{promise=p},respondWith:p=>{promise=p}});
    return promise;
  }
  return {trigger,added,fetched,deleted,page};
}
const request=(url,method='GET',mode='navigate')=>({url,method,mode});
test('installation caches only the static communication page and activation removes only own old cache',async()=>{
  const w=worker();
  await w.trigger('install');
  assert.deepEqual(w.added,[scope+'offline.html']);
  await w.trigger('activate');
  assert.deepEqual(w.deleted,['signal-offline:'+scope+':v0']);
});
test('online app navigation is network first; offline falls back to the static page',async()=>{
  let w=worker();
  assert.equal((await w.trigger('fetch',{request:request(scope)})).body,'network');
  w=worker({online:false});
  assert.equal(await w.trigger('fetch',{request:request(scope+'index.html')}),w.page);
  assert.equal(await w.trigger('fetch',{request:request(scope+'#/talk')}),w.page);
  assert.equal(await w.trigger('fetch',{request:request(scope+'offline.html')}),w.page);
});
test('never intercepts POST, cross-origin, API, assets or data-bearing query URLs',()=>{
  const w=worker();
  for(const r of [request(scope,'POST'),request('https://other.test/'),request(scope+'api/clip'),
    request(scope+'assets/chunk.js','GET','cors'),request(scope+'?participant=private'),
    request(scope+'offline.html?text=private'),request(scope+'other.html')])
    assert.equal(w.trigger('fetch',{request:r}),undefined);
  assert.equal(w.fetched.length,0);
});
test('standalone page does not include external resources or store user text',()=>{
  const page=fs.readFileSync(path.join(__dirname,'../public/offline.html'),'utf8');
  assert.match(page,/lang="uz"/); assert.match(page,/Gapira olmayman/);
  assert.match(page,/<textarea/); assert.match(page,/textContent/);
  assert.doesNotMatch(page,/https?:\/\/|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|<script[^>]+src=/);
});
