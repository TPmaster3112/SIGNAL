// Drive the same WebAssembly runtime used by the app without a web server or real camera.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const ort = require('onnxruntime-web/wasm');
const [mode, graph, weights, probes] = process.argv.slice(2);
const baseline = mode === 'baseline';
const dimensions = baseline ? [32,1662] : [1,60,600];
const outputs = baseline ? 50 : 1456;
const count = dimensions.reduce((a,b) => a*b);
const input = baseline ? 'landmarks' : 'motion';
const argmax = values => values.indexOf(Math.max(...values));

async function verify() {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(fs.readFileSync(graph), {
    externalData: [{path: baseline ? 'best_model.pth' : 'sign_model.pth', data: fs.readFileSync(weights)}],
    executionProviders: ['wasm'], graphOptimizationLevel: baseline ? 'disabled' : 'all',
  });
  try {
    const bytes = fs.readFileSync(probes);
    const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
    const size = count + outputs;
    assert.ok(data.length > 0 && data.length % size === 0);
    let error = 0;
    for (let pos=0; pos<data.length; pos+=size) {
      const reference = data.subarray(pos + count, pos + size);
      const tensor = new ort.Tensor('float32',data.subarray(pos, pos + count), dimensions);
      try {
        const { logits } = await session.run({ [input]: tensor });
        try {
          assert.deepEqual(logits.dims, [1, outputs]);
          assert.equal(argmax(logits.data), argmax(reference));
          for (let i = 0; i < outputs; i++) error = Math.max(error, Math.abs(logits.data[i]-reference[i]));
        } finally { logits.dispose(); }
      } finally { tensor.dispose(); }
    }
    assert.ok(error < 1e-4, 'Logit difference ' + error);
    console.log(mode, data.length / size, 'synthetic WebAssembly probes, maximum absolute logit error', error);
  } finally {
    await session.release();
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
