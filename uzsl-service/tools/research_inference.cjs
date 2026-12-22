// Private stdin/stdout worker for training.evaluate_research. No network, disk outputs or label input.
// Only transpile our own tracked geometry source. Never interpret content from a recording or checkpoint.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const ts = require('typescript');
const ort = require('onnxruntime-web/wasm');
const spec = require('../../src/data/uzslResearch.json');
const root = path.resolve(__dirname, '../..');

function readPinned(file, max, hash) {
  if (fs.statSync(file).size > max) throw new Error('Size limit');
  const bytes = fs.readFileSync(file);
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('Hash mismatch');
  return bytes;
}

async function run() {
  const graph = readPinned(path.join(root, 'public/research/uzsl.graph'), 160000, spec.graphSha256);
  const weights = readPinned(process.argv[2], spec.bytes, spec.sha256);
  const file = path.join(root, 'src/services/research/motion.ts');
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const geometry = {};
  new Function('exports', compiled)(geometry);
  ort.env.wasm.numThreads = 1;
  const model = await ort.InferenceSession.create(graph, {
    executionProviders: ['wasm'], graphOptimizationLevel: 'all',
    externalData: [{ path: 'sign_model.pth', data: weights }],
  });
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    process.stdout.write('ready\n');
    for await (const line of input) {
      const frames = JSON.parse(line).map(geometry.normalizeFrame);
      if (frames.length < 8 || frames.length > 300) throw new Error('Invalid frame count');
      if (frames.filter(frame => Number.isFinite(frame[44])).length < frames.length * .75) {
        process.stdout.write('null\n'); // Not enough visible pose landmarks for this model.
        continue;
      }
      const tensor = new ort.Tensor('float32', geometry.buildMotion(frames), [1, 60, 600]);
      try {
        const { logits } = await model.run({ motion: tensor });
        try {
          if (logits.dims.join() !== '1,1456') throw new Error('Output contract changed');
          const ids = geometry.rankSuggestions(logits.data, spec.labels).map(item => item.id);
          process.stdout.write(JSON.stringify(ids) + '\n');
        } finally {
          logits.dispose();
        }
      } finally {
        tensor.dispose();
      }
    }
  } finally {
    input.close();
    await model.release();
  }
}

run().catch(() => {
  // Do not include JSON parser excerpts, private paths or input data in diagnostics.
  process.stderr.write('Could not run the pinned local research model. Check dependencies and hashes.\n');
  process.exitCode = 1;
});
