const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const baseline = require('../src/data/uzslBaseline.json').labels;
const research = require('../src/data/uzslResearch.json').labels;
const vocabulary = require('../src/data/uzslExpandedLexicon.json');

function load(file) {
  const result = {};
  const src = fs.readFileSync(path.join(__dirname, '../src', file + '.ts'), 'utf8');
  new Function('exports', ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText)(result);
  return result;
}
const { spellingKey, uniqueLabelIndex, wordTargets, researchTarget, dictionaryDraft } = load('services/uzslWordActions');
const { PERSONAL_UZSL_MODE, personalLanguageForMode, personalSignsForMode } = load('data/signLanguages');

test('dictionary links preserve Uzbek letters and never choose between duplicate research labels', () => {
  assert.equal(spellingKey(' OʻT  '), "o't");
  assert.notEqual(spellingKey('Ot'), spellingKey('O‘t'));
  const index = uniqueLabelIndex(['O‘t', 'Oʼt', 'Ot', 'Ovqat_tayyorlash', '']);
  const target = latin => wordTargets({id:'test', latin, recognitionStatus:'dictionary'},baseline,index).research;
  assert.equal(target('o’t'), null);
  assert.equal(target('Ot'), 2);
  assert.equal(target('Ovqat   tayyorlash'), 3);
  assert.equal(target('Ovqat'), null);
  assert.equal(target(' '), null);
  assert.equal(wordTargets({id:'letter_o',latin:'Ot',recognitionStatus:'alphabet'},baseline,index).research,null);
});

test('linking a lexical entry cannot grant baseline status or use the chosen trial as an output', () => {
  const index = uniqueLabelIndex(research);
  const targets = word => wordTargets(word, baseline, index);
  const rahmat = vocabulary.find(w => w.id === 'rahmat');
  assert.deepEqual(targets(rahmat), {baseline:null, research:432});
  assert.equal(research[432],'Rahmat');
  assert.equal(targets({...rahmat,recognitionStatus:'trained'}).baseline,null);
  assert.equal(targets({...rahmat,id:'bahor',latin:'Bahor'}).baseline,null);
  for (const id of baseline) assert.equal(targets({id,latin:id,recognitionStatus:'trained'}).baseline,id);
  for (const word of vocabulary) {
    const {baseline, research:trial} = targets(word);
    assert.equal(baseline,null);
    if (trial !== null) assert.equal(spellingKey(research[trial]),spellingKey(word.latin));
  }
});

test('research targets require a canonical integer within the supplied model label list', () => {
  for (const value of [null,'',' 0','01','+1','-2','1.0','1e3','1456','12345','Rahmat']) {
    assert.equal(researchTarget(value, research.length), null);
  }
  assert.equal(researchTarget('0',research.length),0);
  assert.equal(researchTarget('1455',research.length),1455);
});

test('only two bounded dictionary strings can prefill an editable personal sign', () => {
  const fields = {latin:' Rahmat ',uzbek:'Раҳмат'};
  assert.deepEqual(dictionaryDraft(fields), {label:'Rahmat', meaning:'Раҳмат', languageCode:'uzsl',category:'general'});
  for (const value of [null,[],{},true,{...fields, id:'test'}, {...fields,samples:[]}, {...fields,latin:'  '},
      {...fields,uzbek:123}, {...fields,latin:'x'.repeat(51)}, {...fields,uzbek:'x'.repeat(101)},
      {...fields,uzbek:'hidden\nfield'}]) assert.equal(dictionaryDraft(value),null);
  for (const {latin, uzbek} of vocabulary) assert.ok(dictionaryDraft({latin, uzbek}),latin);
});

test('a local UzSL mode has no other languages and the baseline has no personal signs', () => {
  const signs = [{languageCode:'uzsl'}, {languageCode:'asl'}, {}, {languageCode:'personal'}];
  assert.equal(personalLanguageForMode(PERSONAL_UZSL_MODE),'uzsl');
  assert.deepEqual(personalSignsForMode(signs,'uzsl'),[]);
  assert.deepEqual(personalSignsForMode(signs,PERSONAL_UZSL_MODE), [signs[0]]);
  assert.deepEqual(personalSignsForMode(signs,'asl'),[signs[1]]);
  assert.deepEqual(personalSignsForMode(signs,'personal'),signs.slice(2));
  assert.deepEqual(personalSignsForMode(signs,'all'),signs);
});
