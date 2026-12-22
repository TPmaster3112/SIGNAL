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
