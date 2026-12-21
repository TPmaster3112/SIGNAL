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

interface PinnedGraph {
  spec: { url: string; bytes: number; sha256: string; graphSha256: string; labels: string[] };
  graph: string;
  weights: string;
  input: string;
  shape: number[];
  disableOptimizations?: boolean;
}

export async function loadPinnedGraph(config: PinnedGraph, signal: AbortSignal, localFile?: File) {
  const { spec } = config;
  if (!crypto.subtle) throw new Error('Для проверки модели нужен HTTPS или localhost.');
  if (localFile && localFile.size !== spec.bytes) throw new Error('Неверный размер ' + config.weights + '.');
  signal.throwIfAborted();
  const [graph, weights] = await Promise.all([
    download(import.meta.env.BASE_URL + config.graph, signal, 160_000)
      .then((data) => verifyBytes(data, spec.graphSha256)),
    (localFile ? localFile.arrayBuffer() : download(spec.url, signal, spec.bytes))
      .then((data) => verifyBytes(data, spec.sha256)),
  ]);
  signal.throwIfAborted();
  const ort = await import('onnxruntime-web/wasm');
  signal.throwIfAborted();
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(graph, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: config.disableOptimizations ? 'disabled' : 'all',
    externalData: [{ path: config.weights, data: weights }],
  });
  if (signal.aborted) {
    await session.release();
    signal.throwIfAborted();
  }

  let released = false;
  let pending: Promise<Float32Array> | undefined;
  async function execute(values: Float32Array) {
    const input = new ort.Tensor('float32', values, config.shape);
    try {
      const { logits } = await session.run({ [config.input]: input });
      try {
        signal.throwIfAborted();
        if (!(logits.data instanceof Float32Array) ||
            logits.dims.join() !== '1,' + spec.labels.length ||
            !logits.data.every(Number.isFinite)) {
          throw new Error('Модель вернула некорректный результат.');
        }
        return logits.data.slice();
      } finally {
        logits.dispose();
      }
    } finally {
      input.dispose();
    }
  }
  return {
    async predict(values: Float32Array) {
      signal.throwIfAborted();
      if (released || pending) throw new Error('Модель занята или выключена.');
      try {
        pending = execute(values);
        return await pending;
      } finally {
        pending = undefined;
      }
    },
    async release() {
      if (released) return;
      released = true;
      await pending?.catch(() => undefined);
      await session.release();
    },
  };
}
