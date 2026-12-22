// Independent research model, adapted from Sayfullo Bo'rixonzoda (MIT, 2026).
// See public/licenses/uzsl-research-mit.txt. Never use these features for baseline-50.
const EYES = [33, 133, 159, 145, 362, 263, 386, 374, 70, 105, 107, 300, 334, 336];
const WIDTH = 300;
const STEPS = 60; // Private to the external CNN/GRU, not the SIGNAL 32-frame buffer.
const MIN_SPAN = 0.05;

export function normalizeFrame(raw: readonly number[]): Float32Array {
  if (raw.length !== 1662 || !raw.every(Number.isFinite)) throw new Error('Повреждённый кадр.');
  const frame = new Float32Array(WIDTH).fill(NaN);
  const pose = raw.slice(1404, 1536);
  const hasPose = pose.some(Boolean);
  const x = hasPose ? (pose[44] + pose[48]) / 2 : 0.5;
  const y = hasPose ? (pose[45] + pose[49]) / 2 : 0.5;
  const span = Math.hypot(pose[44] - pose[48], pose[45] - pose[49]);
  const scale = span > MIN_SPAN ? span : 1;
  const write = (offset: number, points: readonly number[], stride: number) => {
    if (!points.some(Boolean)) return;
    for (let i = 0; i < points.length; i += stride) {
      frame[offset + i] = (points[i] - x) / scale;
      frame[offset + i + 1] = (points[i + 1] - y) / scale;
      frame[offset + i + 2] = points[i + 2] / scale;
      if (stride === 4) frame[offset + i + 3] = points[i + 3];
    }
  };
  write(0, pose, 4);
  // SIGNAL packs right first. The external checkpoint expects left first.
  write(132, raw.slice(1599), 3);
  write(195, raw.slice(1536, 1599), 3);
  write(258, EYES.flatMap((i) => raw.slice(i * 3, i * 3 + 3)), 3);
  return frame;
}

export type MotionQuality = {
  frames: number;
  visible: number;
  shoulders: number;
  issue: 'length' | 'hands' | 'shoulders' | null;
};

export function hasShoulderScale(frame: Float32Array): boolean {
  // After normalization the distance is 1 if the two shoulders provided the
  // reference scale. With the fallback it is at most MIN_SPAN, or NaN with no pose.
  return Math.hypot(frame[44] - frame[48], frame[45] - frame[49]) > 0.99;
}

export function motionQuality(frames: readonly Float32Array[]): MotionQuality {
  const n = frames.length;
  let visible = 0;
  let shoulders = 0;
  for (const frame of frames) {
    if (Number.isFinite(frame[132]) || Number.isFinite(frame[195])) visible++;
    if (hasShoulderScale(frame)) shoulders++;
  }
  const issue = n < 8 || n > 300 || frames.some(f => f.length !== WIDTH) ? 'length'
    : visible < 8 || visible < n * .75 ? 'hands'
    : shoulders < n * .75 ? 'shoulders' : null;
  return { frames: n, visible, shoulders, issue };
}

export function buildMotion(frames: readonly Float32Array[]): Float32Array {
  const { issue } = motionQuality(frames);
  if (issue === 'length') {
    throw new Error('Нужно от 8 до 300 кадров одного жеста.');
  }
  if (issue === 'hands') {
    throw new Error('Руки плохо видны. Держите их в кадре и повторите жест.');
  }
  if (issue === 'shoulders') {
    throw new Error('Не удалось определить расстояние между плечами. Встаньте лицом к камере, покажите оба плеча и повторите жест.');
  }
  const motion = new Float32Array(STEPS * WIDTH * 2);
  const channel = new Float32Array(frames.length);
  for (let col = 0; col < WIDTH; col++) {
    // Missing values inside gaps are interpolated, edges repeat, absent channels stay zero.
    let last = -1;
    for (let t = 0; t < frames.length; t++) {
      const value = frames[t][col];
      if (Number.isNaN(value)) continue;
      if (!Number.isFinite(value)) throw new Error('Повреждённая координата.');
      if (last < 0) channel.fill(value, 0, t);
      else for (let i = last + 1; i < t; i++) {
        channel[i] = channel[last] + (value - channel[last]) * (i - last) / (t - last);
      }
      channel[t] = value;
      last = t;
    }
    if (last < 0) continue;
    channel.fill(channel[last], last + 1);
    for (let t = 0; t < STEPS; t++) {
      const index = t * WIDTH * 2 + col;
      const position = t * (channel.length - 1) / (STEPS - 1);
      const left = Math.floor(position);
      motion[index] = channel[left] + (position - left) * (channel[Math.ceil(position)] - channel[left]);
      if (t > 0) motion[index + WIDTH] = (motion[index] - motion[index - WIDTH * 2]) * 3;
    }
  }
  if (!motion.every(Number.isFinite)) throw new Error('Некорректные признаки движения.');
  return motion;
}

export function rankSuggestions(logits: Float32Array, labels: readonly string[]) {
  if (logits.length !== 1456 || labels.length !== logits.length || !logits.every(Number.isFinite)) {
    throw new Error('Некорректный ответ экспериментальной модели.');
  }
  return Array.from(logits.keys()).sort((a, b) => logits[b] - logits[a]).slice(0, 3)
    .map((id) => ({ id, word: labels[id] }));
}
