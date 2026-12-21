const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadTypeScript(filename, cache = new Map()) {
  const resolved = path.resolve(filename);
  if (cache.has(resolved)) return cache.get(resolved).exports;
  const source = fs.readFileSync(resolved, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      resolveJsonModule: true,
      esModuleInterop: true,
    },
  }).outputText;
  const loaded = { exports: {} };
  cache.set(resolved, loaded);
  const localRequire = (specifier) => {
    if (specifier.startsWith('.')) {
      const base = path.resolve(path.dirname(resolved), specifier);
      if (fs.existsSync(base) && fs.statSync(base).isFile()) {
        if (base.endsWith('.json')) return JSON.parse(fs.readFileSync(base, 'utf8'));
        return require(base);
      }
      if (fs.existsSync(`${base}.ts`)) return loadTypeScript(`${base}.ts`, cache);
      if (fs.existsSync(`${base}.json`)) return JSON.parse(fs.readFileSync(`${base}.json`, 'utf8'));
    }
    return require(specifier);
  };
  new Function('exports', 'require', 'module', compiled)(loaded.exports, localRequire, loaded);
  return loaded.exports;
}

const payloadPath = process.argv[2];
if (!payloadPath) {
  console.error('Usage: node tests/helpers/compute_integrity_hash.cjs <payload.json>');
  process.exit(2);
}
const root = path.resolve(__dirname, '..', '..');
const integrity = loadTypeScript(path.join(root, 'src', 'services', 'uzslDatasetIntegrity.ts'));
const payload = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
const result = integrity.buildDatasetIntegrity(payload);
process.stdout.write(
  JSON.stringify({
    ok: result.ok,
    errors: result.errors,
    sha: result.manifest ? result.manifest.manifestSha256 : null,
  })
);
