import type { UzslPrediction } from './uzslInference';

type LocalModel = {
  predict: (window: Float32Array) => Promise<Float32Array>;
  release: () => Promise<void>;
};

// Same window, loss tolerance and inference pacing as backend/main.py.
// The two providers never share a window, weight storage or connection.
const SIZE = 32;
const CHANNELS = 1662;

export function decodeBaseline(logits: Float32Array, labels: readonly string[]) {
  if (logits.length !== 50 || labels.length !== 50 || !logits.every(Number.isFinite)) {
    throw new Error('UzSL modelining javobi noto‘g‘ri.');
  }
  const max = Math.max(...logits);
  let norm = 0;
  for (const score of logits) norm += Math.exp(score - max);
  return { prediction: labels[logits.indexOf(max)], confidence: Math.round(10_000 / norm) / 10_000 };
}

export function streamBaseline(
  model: LocalModel,
  labels: readonly string[],
  notify: (value: UzslPrediction) => void,
  onError: (error: unknown) => void,
  now = () => performance.now()
) {
  const frames: Float32Array[] = [];
  let lastFrame = -Infinity;
  let lastInference = -Infinity;
  let generation = 0;
  let frameNumber = 0;
  let absent = 0;
  let running = false;
  let requested = false;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function schedule() {
    if (closed || running || timer !== undefined || !requested || frames.length < SIZE) return;
    const delay = 500 - (now() - lastInference);
    if (delay > 0) {
      timer = setTimeout(() => {
        timer = undefined;
        schedule();
      }, delay);
      return;
    }
    void run();
  }

  async function run() {
    running = true;
    requested = false;
    lastInference = now();
    const started = frameNumber;
    const sequence = generation;
    const input = new Float32Array(SIZE * CHANNELS);
    frames.forEach((frame, i) => input.set(frame, i * CHANNELS));
    try {
      const scores = await model.predict(input);
      if (!closed && generation === sequence && frameNumber - started < SIZE) {
        notify({ ...decodeBaseline(scores, labels), handsVisible: true, bufferSize: SIZE });
      }
    } catch (error) {
      if (!closed) {
        void disconnect();
        onError(error);
      }
    } finally {
      running = false;
      schedule();
    }
  }

  async function disconnect() {
    if (closed) return;
    closed = true;
    frames.length = 0;
    if (timer !== undefined) clearTimeout(timer);
    await model.release();
  }

  function sendFrame(vector: number[], bothHands: boolean) {
    const at = now();
    if (closed || at - lastFrame < 1000 / 30 || vector.length !== CHANNELS ||
        !vector.every(v => Number.isFinite(v) && Math.abs(v) <= 3.4e38)) return;
    lastFrame = at;
    if (bothHands) {
      absent = 0;
      ++frameNumber;
      frames.push(Float32Array.from(vector));
      if (frames.length > SIZE) frames.shift();
      if (frames.length === SIZE) requested = true;
    } else if (frames.length && ++absent > 5) {
      frames.length = 0;
      generation++;
      requested = false;
    }
    notify({ prediction: null, confidence: null, handsVisible: frames.length > 0, bufferSize: frames.length });
    schedule();
  }
  return { sendFrame, disconnect };
}
