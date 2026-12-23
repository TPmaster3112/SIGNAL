const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '../src/services/uzslCollectionPlan.ts'), 'utf8');
const service = {};
new Function('exports', 'crypto', ts.transpileModule(source, {
  compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020 }
}).outputText)(service, webcrypto);

const { addRepetitions, collectionPlan, exportReceipt, checkExport } = service;
const classes = [
  {id:'bahor', group:'baseline'}, {id:'rahmat', group:'added'}, {id:'ona',group:'added'}, {id:'bugun',group:'control'}
];
const sign = gloss => ({ kind:'sign', gloss });

test('repetitions cover multiple sign segments without counting transitions or changing the previous batch', () => {
  const previous = new Map([['bahor',1]]);
  const totals = addRepetitions(previous,[
    {segments:[sign('bahor'),{kind:'transition',gloss:''},sign('rahmat')]},
    {segments:[sign('rahmat'),{kind:'non-sign',gloss:''},sign('ona')]}
  ]);
  assert.deepEqual([...totals],[['bahor',2],['rahmat',2],['ona',1]]);
  assert.deepEqual([...previous],[['bahor',1]]);
  assert.deepEqual(addRepetitions(previous,[]),previous);
});

test('queue prioritizes missing examples, rotates ties and caps contributions per sign', () => {
  const totals = new Map([['bahor',7],['rahmat',2],['ona',1],['bugun',1]]);
  const choose = current => collectionPlan(classes, 'all', totals, 2, current);
  assert.equal(choose('').next.id,'ona');
  assert.equal(choose('ona').next.id,'bugun');
  assert.equal(choose('bugun').next.id,'ona');
  assert.deepEqual(choose('rahmat'),{next:classes[2], complete:2,remaining:2,size:4});
  assert.throws(()=>collectionPlan(classes,'all',totals,0,''));
});

test('control signs and base classes stay separate and a finished plan cannot start another class', () => {
  const totals = new Map([['rahmat',5],['ona',5]]);
  const choose = group => collectionPlan(classes, group, totals, 5, '');
  assert.deepEqual(choose('added'),{next:null,complete:2,remaining:0,size:2});
  assert.equal(choose('baseline').next.id,'bahor');
  assert.equal(choose('control').next.id,'bugun');
  assert.deepEqual(collectionPlan([], 'control', totals, 1, ''),{next:null,complete:0,remaining:0,size:0});
});

test('a batch can be released only after a byte-for-byte match and local read failures are handled', async () => {
  const body = JSON.stringify({example: 1});
  const receipt = exportReceipt(new Blob([body]));
  assert.equal(await checkExport(receipt,new Blob([body])), 'match');
  assert.equal(await checkExport(receipt,new Blob([body.replace('1','2')])), 'different');
  assert.equal(await checkExport(receipt,new Blob([body, ' '])), 'different');
  const unreadable = {size:receipt.bytes, async arrayBuffer() { throw Error('unavailable'); }};
  assert.equal(await checkExport(receipt,unreadable),'unavailable');
  assert.equal(await checkExport(exportReceipt(unreadable),new Blob([body])),'unavailable');
  assert.deepEqual(Object.keys(receipt).sort(),['bytes','digest']);
});
