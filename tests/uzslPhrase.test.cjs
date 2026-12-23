const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
const source = path.resolve(__dirname,'../src/services/uzslPhrase.ts');
function api() {
  assert.ok(fs.existsSync(source), 'phrase composer is not implemented');
  const code = ts.transpileModule(fs.readFileSync(source,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  const exports = {};
  new Function('exports',code)(exports);
  return exports;
}
test('confirmed suggestion appends to the editable phrase, without mutating existing text',()=>{
  const {appendUzslWord} = api();
  assert.equal(appendUzslWord('','Salom'),'Salom');
  assert.equal(appendUzslWord('Salom  ','  sizga  '),'Salom sizga');
  assert.equal(appendUzslWord('Salom','Salom'),'Salom Salom');
});
test('unknown, blank or excessive suggestions cannot override the phrase',()=>{
  const {appendUzslWord,PHRASE_LIMIT} = api();
  assert.equal(appendUzslWord('Salom',''),null);
  assert.equal(appendUzslWord('Salom','  '),null);
  assert.equal(appendUzslWord('Salom','a\nb'),null);
  assert.equal(appendUzslWord('a'.repeat(PHRASE_LIMIT-2),'b'),'a'.repeat(PHRASE_LIMIT-2)+' b');
  assert.equal(appendUzslWord('a'.repeat(PHRASE_LIMIT-1),'b'),null);
});
