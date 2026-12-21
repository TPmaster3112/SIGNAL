import spec from '../../data/uzslResearch.json';
import { buildMotion, rankSuggestions } from './motion';

export async function verifyBytes(data: ArrayBuffer, digest: string) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== digest) {
    throw new Error('Не совпадает контрольная сумма модели. Загрузка отменена.');
  }
  return new Uint8Array(data);
}

async function download(url: string, signal: AbortSignal, max: number) {
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok || !response.body) throw new Error('Не удалось загрузить модель. Проверьте подключение.');
  const reader = response.body.getReader();
  const bytes = new Uint8Array(max);
  let pos = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (pos + value.length > max) {
      await reader.cancel();
      throw new Error('Превышен размер файла модели.');
    }
    bytes.set(value, pos);
    pos += value.length;
  }
  return bytes.buffer.slice(0, pos);
}

export async function loadResearchModel(signal: AbortSignal, localFile?: File) {
  if (!crypto.subtle) throw new Error('Для проверки модели нужен HTTPS или localhost.');
  if (localFile && localFile.size !== spec.bytes) throw new Error('Неверный размер sign_model.pth.');
  const [graph, weights] = await Promise.all([
    download(import.meta.env.BASE_URL + 'research/uzsl.graph', signal, 100_000)
      .then((data) => verifyBytes(data, spec.graphSha256)),
    (localFile ? localFile.arrayBuffer() : download(spec.url, signal, spec.bytes))
      .then((data) => verifyBytes(data, spec.sha256)),
  ]);
  signal.throwIfAborted();
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(graph, {
    executionProviders: ['wasm'],
    externalData: [{ path: 'sign_model.pth', data: weights }],
  });
  if (signal.aborted) {
    await session.release();
    signal.throwIfAborted();
  }
  return {
    async predict(frames: readonly Float32Array[]) {
      const input = new ort.Tensor('float32', buildMotion(frames), [1, 60, 600]);
      try {
        const { logits } = await session.run({ motion: input });
        try {
          if (!(logits.data instanceof Float32Array) || logits.dims.join() !== '1,1456') {
            throw new Error('Неверная размерность ответа.');
          }
          return rankSuggestions(logits.data, spec.labels);
        } finally {
          logits.dispose();
        }
      } finally {
        input.dispose();
      }
    },
    release: () => session.release(),
  };
}
