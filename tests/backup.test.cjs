const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const filename = path.join(__dirname, '..', 'src', 'services', 'backup.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const backupModule = { exports: {} };
new Function('exports', 'require', 'module', compiled)(backupModule.exports, require, backupModule);
const { isValidBackupPayload } = backupModule.exports;

function validBackup() {
  const point = { x: 0.25, y: 0.5, z: 0 };
  const frame = Array.from({ length: 21 }, () => point);
  return {
    version: '1.0',
    signs: [
      {
        id: 'sign-1',
        label: 'Rahmat',
        meaning: 'Minnatdorchilik',
        category: 'daily',
        createdAt: 1,
        updatedAt: 2,
        sampleCount: 1,
        samples: [
          {
            id: 'sample-1',
            signId: 'sign-1',
            timestamp: 2,
            duration: 1,
            landmarks: [frame, frame, frame, frame, frame],
          },
        ],
      },
    ],
    settings: { recognitionThreshold: 0.7 },
    quickPhrases: JSON.stringify({ greetings: { phrases: [{ id: 'hello', text: 'Salom' }] } }),
  };
}

test('accepts an exported backup with signs, frames, settings, and phrases', () => {
  assert.equal(isValidBackupPayload(validBackup()), true);
});

test('accepts legacy numeric landmark tuples', () => {
  const backup = validBackup();
  backup.signs[0].samples[0].landmarks = Array.from({ length: 5 }, () =>
    Array.from({ length: 21 }, () => [0.2, 0.3, 0])
  );
  assert.equal(isValidBackupPayload(backup), true);
});

test('rejects malformed landmark data and malformed phrase payloads', () => {
  const badLandmarks = validBackup();
  badLandmarks.signs[0].samples[0].landmarks[0] = [{ x: 'bad', y: 0, z: 0 }];
  assert.equal(isValidBackupPayload(badLandmarks), false);

  const badPhrases = validBackup();
  badPhrases.quickPhrases = JSON.stringify({ greetings: { phrases: [{ text: 'Missing id' }] } });
  assert.equal(isValidBackupPayload(badPhrases), false);
});

test('paired-hand local backups preserve both hands but reject incomplete or mixed widths', () => {
  const backup = validBackup();
  const sample = backup.signs[0].samples[0];
  sample.landmarks = sample.landmarks.map(points => [...points, ...points]);
  assert.equal(isValidBackupPayload(backup), true);
  sample.landmarks[2].pop();
  assert.equal(isValidBackupPayload(backup), false);
  sample.landmarks[2].length = 21;
  assert.equal(isValidBackupPayload(backup), false);
  sample.landmarks = sample.landmarks.map(points => points.slice(0, 21));
  backup.signs[0].samples.push({...sample, id:'pair', landmarks:sample.landmarks.map(points=>[...points,...points])});
  assert.equal(isValidBackupPayload(backup), false);
});

const community = {};
const communityFile = path.join(__dirname, '..', 'src', 'services', 'communitySigns.ts');
new Function('exports', 'require',ts.transpileModule(fs.readFileSync(communityFile, 'utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText)(community, name=>name==='./backup'?backupModule.exports:require(name));

function pack(signs) {
  return community.createCommunitySignPackage({name:'sample', languageCode:'personal', languageName:'Personal',
    description:'demo',version:'1', tags:[],license:'NOASSERTION'}, signs);
}

test('rejects duplicate sign or sample IDs and mismatched community counts or parent links', () => {
  const original = validBackup().signs[0];
  assert.equal(isValidBackupPayload({signs:[original,original]}),false);
  const other = structuredClone(original);
  other.id = other.samples[0].signId = 'second';
  assert.equal(isValidBackupPayload({signs:[original,other]}),false);
  const pkg = pack([other]);
  assert.equal(community.validateCommunitySignPackage(pkg), true);
  pkg.metadata.sampleCount++;
  assert.equal(community.validateCommunitySignPackage(pkg), false);
  pkg.metadata.sampleCount--;
  other.samples[0].landmarks[2].push({x:0,y:0,z:0});
  assert.equal(community.validateCommunitySignPackage(pkg), false);
  other.samples[0].landmarks[2].pop();
  other.samples[0].signId = 'someone-else';
  assert.equal(community.validateCommunitySignPackage(pkg), false);
});

test('colliding IDs keep all original records and relink imported samples without mutating input', () => {
  const originals = validBackup().signs;
  const pkg = pack(structuredClone(originals));
  const before = structuredClone(pkg);
  const merged = community.mergeCommunitySigns(originals,pkg);
  const again = community.mergeCommunitySigns(merged,pkg);
  assert.equal(again.length, 3);
  assert.deepEqual(again[0], originals[0]);
  assert.equal(new Set(again.map(sign=>sign.id)).size, 3);
  assert.equal(new Set(again.map(sign=>sign.samples[0].id)).size, 3);
  assert.ok(again.every(sign=>sign.samples[0].signId===sign.id));
  assert.equal(isValidBackupPayload({signs:again}),true);
  assert.deepEqual(pkg,before);
});
