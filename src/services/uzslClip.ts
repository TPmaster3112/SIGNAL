/** An explicitly delimited, on-device clip. Never feeds the streaming hand-loss counter. */
export type ClipFrame = { timestampMs: number; landmarks: number[] };
const WIDTH = 1662;
const SIZE = 32;

/** Mirror training.data.extract_examples before the unchanged 32 × 708 preprocessing. */
export function clipWindow(frames: readonly ClipFrame[]): Float32Array {
  if (frames.length < 8 || frames.length > 300) throw new Error('Для жеста нужно от 8 до 300 кадров.');
  let last = -Infinity;
  let hands = 0;
  let face = 0;
  for (const {timestampMs, landmarks} of frames) {
    if (!Number.isSafeInteger(timestampMs) || timestampMs < 0 || timestampMs - last < 100)
      throw new Error('Неверное время кадра.');
    last = timestampMs;
    if (landmarks.length !== WIDTH) throw new Error('Неверная длина кадра.');
    for (const n of landmarks) {
      if (!Number.isFinite(n) || !Number.isFinite(Math.fround(n))) throw new Error('Неверные координаты кадра.');
    }
    if (landmarks.slice(1536).some(Boolean)) hands++;
    // Baseline preprocessing centers on the x/y of face landmark 17.
    if (landmarks[51] || landmarks[52]) face++;
  }
  if (hands < 8 || hands < frames.length * .75)
    throw new Error('Покажите руки в кадре на протяжении всего жеста.');
  if (!face) throw new Error('Не виден ориентир лица. Держите лицо и руки в кадре.');

  const out = new Float32Array(SIZE * WIDTH);
  const start = frames[0].timestampMs;
  const step = (last - start) / (SIZE - 1);
  let right = 1;
  for (let i = 0; i < SIZE; i++) {
    const t = i === SIZE - 1 ? last : start + step * i;
    while (right < frames.length - 1 && frames[right].timestampMs < t) right++;
    const a = frames[right - 1], b = frames[right];
    const weight = (t - a.timestampMs) / (b.timestampMs - a.timestampMs);
    for (let col = 0; col < WIDTH; col++) {
      out[i * WIDTH + col] = Math.fround(a.landmarks[col]) * (1 - weight) + Math.fround(b.landmarks[col]) * weight;
    }
  }
  if (!out.every(Number.isFinite)) throw new Error('Неверные координаты кадра.');
  return out;
}

export function clipSuggestions(logits: Float32Array): number[] {
  if (logits.length !== 50 || !logits.every(Number.isFinite)) throw new Error('Неверный ответ модели UzSL.');
  return Array.from(logits.keys()).sort((a,b) => logits[b] - logits[a]).slice(0, 3);
}
