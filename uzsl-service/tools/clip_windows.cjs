// Geometry check using generated probes from tools.verify_clip, without camera or network.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const [directory, ...lengths] = process.argv.slice(2);
const api = {};
const source = path.join(__dirname, '../../src/services/uzslClip.ts');
new Function('exports', ts.transpileModule(fs.readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText)(api);
const windows = lengths.map(value => {
  const length = Number(value);
  if (!Number.isInteger(length) || length < 8 || length > 300) throw new Error('Invalid probe length');
  const bytes = fs.readFileSync(path.join(directory, length + '.bin'));
  const rows = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const frames = Array.from({ length }, (_, i) => ({
    timestampMs: rows[i * 1663], landmarks: Array.from(rows.subarray(i * 1663 + 1, (i + 1) * 1663))
  }));
  return Buffer.from(api.clipWindow(frames).buffer);
});
fs.writeFileSync(path.join(directory, 'windows.bin'), Buffer.concat(windows), { flag: 'wx' });
