// Private offline inference using the exact browser graph, weights, and clip geometry.
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const ort = require('onnxruntime-web/wasm');
const spec = require('../../src/data/uzslBaseline.json');
const geometry = require('../../scripts/load_clip.cjs');
const root = path.resolve(__dirname, '../..');

function readPinned(file, limit, hash, exact = false) {
  const size = fs.statSync(file).size;
  if (size > limit || (exact && size !== limit)) throw new Error('Invalid file size');
  const bytes = fs.readFileSync(file);
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('Hash mismatch');
  return bytes;
}

async function run() {
  const graph = readPinned(path.join(root, 'public/models/baseline.graph'), 160000, spec.graphSha256);
  const weights = readPinned(process.argv[2], spec.bytes, spec.sha256, true);
  ort.env.wasm.numThreads = 1;
  const model = await ort.InferenceSession.create(graph, {
    executionProviders: ['wasm'], graphOptimizationLevel: 'disabled',
    externalData: [{path: 'best_model.pth', data: weights}],
  });
  const input = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
  try {
    process.stdout.write('ready\n');
    for await (const line of input) {
      const frames = JSON.parse(line);
      let window;
      try { window = geometry.clipWindow(frames); }
      catch { process.stdout.write('null\n'); continue; }
      const tensor = new ort.Tensor('float32', window, [32,1662]);
      try {
        const {logits} = await model.run({landmarks:tensor});
        try {
          if (logits.dims.join() !== '1,50' || !(logits.data instanceof Float32Array)) throw new Error('Output changed');
          process.stdout.write(JSON.stringify(geometry.clipSuggestions(logits.data))+'\n');
        } finally { logits.dispose(); }
      } finally { tensor.dispose(); }
    }
  } finally { input.close(); await model.release(); }
}
run().catch(() => {
  process.stderr.write('Could not run the pinned local baseline graph. Check dependencies and hashes.\n');
  process.exitCode = 1;
});
