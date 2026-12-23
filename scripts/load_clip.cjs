// Execute the actual browser sampling functions in Node tests and Python parity probes.
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(name, imports = {}) {
  const source = readFileSync(path.join(__dirname, '../src/services', name + '.ts'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const api = {};
  new Function('exports', 'require', code)(api, key => imports[key]);
  return api;
}

module.exports = load('uzslClip', {'./uzslLandmarkDataset':load('uzslLandmarkDataset')});
