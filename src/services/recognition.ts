import type { HandLandmarks, Landmark } from './handTracking';

// Types
export interface SignTemplate {
  id: string;
  label: string;
  meaning: string;
  samples: LandmarkSequence[];
}

export interface LandmarkSequence {
  frames: Landmark[][];
  duration: number;
  timestamp: number;
}

export interface RecognitionResult {
  signId: string | null;
  label: string;
  meaning: string;
  confidence: 'high' | 'low' | 'unknown';
  distance: number;
  allScores: Array<{ signId: string; label: string; distance: number }>;
}

export interface RecognitionConfig {
  threshold: number;
  minSamples: number;
  maxFrames: number;
  normalizeLength: number;
}

export interface VocabularyEvaluation {
  testedSamples: number;
  correctSamples: number;
  ambiguousSamples: number;
  unknownSamples: number;
  wrongSamples: number;
  unopposedSamples: number;
  withoutClassMatches: number;
  accuracyPercent: number;
  classes: number;
  perSign: Array<{
    signId: string;
    label: string;
    tested: number;
    correct: number;
    wrong: number;
    ambiguous: number;
    unknown: number;
    unopposed: number;
    alternatives: number;
    withoutClassMatches: number;
    confusions: Array<{signId:string; label:string; count:number}>;
    withoutClassConfusions: Array<{signId:string; label:string; count:number}>;
    reviewExamples: number[];
    accuracyPercent: number;
  }>;
}

// Default configuration
export const DEFAULT_CONFIG: RecognitionConfig = {
  threshold: 0.7,
  minSamples: 5,
  maxFrames: 60,
  normalizeLength: 30,
};

export function personalConfig(read = () => localStorage.getItem('signal-settings')): RecognitionConfig {
  try {
    const saved = JSON.parse(read() || '{}');
    return {
      ...DEFAULT_CONFIG,
      threshold: Number.isFinite(saved.recognitionThreshold)
        ? Math.min(.95, Math.max(.5, saved.recognitionThreshold)) : DEFAULT_CONFIG.threshold,
      minSamples: Number.isFinite(saved.minSamples)
        ? Math.min(20, Math.max(1, Math.round(saved.minSamples))) : DEFAULT_CONFIG.minSamples,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

// Landmark indices for key points (wrist + fingertips)
const KEY_LANDMARKS = [0, 4, 8, 12, 16, 20]; // wrist, thumb tip, index tip, middle tip, ring tip, pinky tip

function isValidLandmarkFrame(frame: unknown): frame is Landmark[] {
  return (
    Array.isArray(frame) &&
    (frame.length === 21 || frame.length === 42) &&
    frame.every(
        (point) =>
          !!point &&
          Number.isFinite(point.x) &&
          Number.isFinite(point.y) &&
          Number.isFinite(point.z) &&
          (point.visibility === undefined || Number.isFinite(point.visibility))
      )
  );
}

/** Personal templates only. Never persist the full pose, face or camera frame. */
export function personalFrame(hands: readonly HandLandmarks[]): Landmark[] | null {
  if (hands.length !== 1 && hands.length !== 2) return null;
  if (hands.some(hand => hand.landmarks.length !== 21 || !isValidLandmarkFrame(hand.landmarks))) return null;
  if (hands.length === 2 && hands[0].handedness === hands[1].handedness) return null;
  const ordered = hands.length === 2 && hands[0].handedness === 'Right' ? [hands[1], hands[0]] : hands;
  return ordered.flatMap(hand => hand.landmarks.map(({ x, y, z }) => ({ x, y, z })));
}

function usableSequence(frames: Landmark[][]) {
  if (!Array.isArray(frames)) return [];
  const usable = frames.filter(isValidLandmarkFrame);
  return usable.every(frame => frame.length === usable[0].length) ? usable : [];
}

/**
 * Normalize the hand shape for translation and scale, preserving orientation.
 * Uses wrist as origin, normalizes by hand size (distance from wrist to middle finger MCP)
 */
export function normalizeLandmarks(landmarks: Landmark[]): Landmark[] {
  if (landmarks.length < 21) return landmarks;

  const wrist = landmarks[0];
  const middleMcp = landmarks[9];

  // Calculate hand scale (distance from wrist to middle MCP)
  const scale =
    Math.sqrt(
      Math.pow(middleMcp.x - wrist.x, 2) +
        Math.pow(middleMcp.y - wrist.y, 2) +
        Math.pow(middleMcp.z - wrist.z, 2)
    ) || 1;

  // Normalize: translate to wrist origin, scale by hand size
  return landmarks.map((lm) => ({
    x: (lm.x - wrist.x) / scale,
    y: (lm.y - wrist.y) / scale,
    z: (lm.z - wrist.z) / scale,
    visibility: lm.visibility,
  }));
}

/**
 * Extract key features from landmarks for recognition
 * Uses relative positions of fingertips to wrist
 */
export function extractFeatures(landmarks: Landmark[]): number[] {
  const normalized = normalizeLandmarks(landmarks);
  const features: number[] = [];

  // For each key landmark, compute relative position to wrist
  for (const idx of KEY_LANDMARKS) {
    if (normalized[idx]) {
      features.push(normalized[idx].x);
      features.push(normalized[idx].y);
      features.push(normalized[idx].z);
    } else {
      features.push(0, 0, 0);
    }
  }

  // Add pairwise distances between fingertips
  const tips = [4, 8, 12, 16, 20];
  for (let i = 0; i < tips.length; i++) {
    for (let j = i + 1; j < tips.length; j++) {
      const a = normalized[tips[i]];
      const b = normalized[tips[j]];
      if (a && b) {
        const dist = Math.sqrt(
          Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2) + Math.pow(a.z - b.z, 2)
        );
        features.push(dist);
      } else {
        features.push(0);
      }
    }
  }

  // Add angles between fingers (relative to middle finger)
  const middle = normalized[12]; // middle fingertip
  const wrist = normalized[0];
  if (middle && wrist) {
    for (const tipIdx of [4, 8, 16, 20]) {
      const tip = normalized[tipIdx];
      if (tip) {
        // Vector from wrist to middle, wrist to tip
        const v1 = { x: middle.x - wrist.x, y: middle.y - wrist.y, z: middle.z - wrist.z };
        const v2 = { x: tip.x - wrist.x, y: tip.y - wrist.y, z: tip.z - wrist.z };
        const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
        const mag1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y + v1.z * v1.z);
        const mag2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y + v2.z * v2.z);
        const angle =
          mag1 * mag2 > 0 ? Math.acos(Math.max(-1, Math.min(1, dot / (mag1 * mag2)))) : 0;
        features.push(angle);
      } else {
        features.push(0);
      }
    }
  }

  return features;
}

// Wrist-relative finger features alone erase the motion of the entire hand.
// Keep motion in palm units and retain the distance and direction between wrists.
// MediaPipe reports hand depth relative to each wrist, so compare wrists in 2D only.
function sequenceFeatures(frames: Landmark[][]): number[][] {
  const paired = frames[0].length === 42;
  const offsets = paired ? [0, 21] : [0];
  const spans = frames.flatMap(frame => offsets.map(offset => {
    const wrist = frame[offset], palm = frame[offset + 9];
    return Math.hypot(palm.x - wrist.x, palm.y - wrist.y, palm.z - wrist.z);
  })).sort((a, b) => a - b);
  const scale = spans[Math.floor(spans.length / 2)] || 1;
  return frames.map(frame => {
    const features = [];
    for (const offset of offsets) {
      const wrist = frame[offset], origin = frames[0][offset];
      features.push(...extractFeatures(frame.slice(offset, offset + 21)),
        (wrist.x - origin.x) / scale, (wrist.y - origin.y) / scale);
    }
    if (paired) {
      features.push((frame[21].x - frame[0].x) / scale, (frame[21].y - frame[0].y) / scale);
      // Keep distances on a similar scale to a single-hand recording.
      return features.map(value => value * Math.SQRT1_2);
    }
    return features;
  });
}

/**
 * Resample sequence to fixed length using linear interpolation
 */
export function resampleSequence(features: number[][], targetLength: number): number[][] {
  if (!Number.isInteger(targetLength) || targetLength < 1) return [];
  if (features.length === 0) return Array.from({ length: targetLength }, () => []);
  if (features.length === targetLength) return features;
  if (targetLength === 1) return [[...features[0]]];

  const result: number[][] = [];
  const featureDim = features[0].length;

  for (let i = 0; i < targetLength; i++) {
    const srcIndex = (i * (features.length - 1)) / (targetLength - 1);
    const lower = Math.floor(srcIndex);
    const upper = Math.ceil(srcIndex);
    const weight = srcIndex - lower;

    if (lower === upper) {
      result.push([...features[lower]]);
    } else {
      const interpolated = features[lower].map(
        (val, dim) => val * (1 - weight) + features[upper][dim] * weight
      );
      result.push(interpolated);
    }
  }

  return result;
}

/**
 * Compute Euclidean distance between two feature vectors
 */
function euclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

/**
 * Dynamic Time Warping (DTW) distance between two sequences
 * Returns normalized distance (0 = identical, higher = more different)
 */
export function dtwDistance(seq1: number[][], seq2: number[][]): number {
  const n = seq1.length;
  const m = seq2.length;

  if (n === 0 || m === 0) return Infinity;
  const featureCount = seq1[0]?.length ?? 0;
  if (!featureCount || seq2[0]?.length !== featureCount) return Infinity;
  if (
    [...seq1, ...seq2].some(
      (frame) => frame.length !== featureCount || frame.some((value) => !Number.isFinite(value))
    )
  )
    return Infinity;

  // Keep only the previous/current rows to bound memory for longer samples.
  let previous = Array(m + 1).fill(Infinity);
  previous[0] = 0;

  for (let i = 1; i <= n; i++) {
    const current = Array(m + 1).fill(Infinity);
    for (let j = 1; j <= m; j++) {
      const cost = euclideanDistance(seq1[i - 1], seq2[j - 1]);
      current[j] =
        cost +
        Math.min(
          previous[j], // insertion
          current[j - 1], // deletion
          previous[j - 1] // match
        );
    }
    previous = current;
  }

  // Normalize by path length
  const pathLength = n + m;
  return previous[m] / pathLength;
}

/**
 * Build sign templates from stored samples
 */
export function buildSignTemplates(signs: any[]): SignTemplate[] {
  return signs
    .filter((sign) => sign && Array.isArray(sign.samples))
    .map((sign) => ({
      id: sign.id,
      label: sign.label,
      meaning: sign.meaning,
      samples: sign.samples
        .filter((sample: any) => sample && Array.isArray(sample.landmarks))
        .map((sample: any) => ({
          frames: sample.landmarks,
          duration: sample.duration,
          timestamp: sample.timestamp,
        })),
    }));
}

function effectiveConfig(config: RecognitionConfig) {
  const threshold =
    Number.isFinite(config.threshold) && config.threshold > 0
      ? config.threshold
      : DEFAULT_CONFIG.threshold;
  const minSamples =
    Number.isInteger(config.minSamples) && config.minSamples > 0
      ? config.minSamples
      : DEFAULT_CONFIG.minSamples;
  const normalizeLength =
    Number.isInteger(config.normalizeLength) && config.normalizeLength > 1
      ? config.normalizeLength
      : DEFAULT_CONFIG.normalizeLength;
  const maxFrames =
    Number.isInteger(config.maxFrames) && config.maxFrames > 0
      ? config.maxFrames
      : DEFAULT_CONFIG.maxFrames;
  return { threshold, minSamples, normalizeLength, maxFrames };
}

function matchConfidence(distance: number, second: number, threshold: number): RecognitionResult['confidence'] {
  if (!Number.isFinite(distance) || distance >= threshold) return 'unknown';
  const separated = second - distance > Math.max(0.08, threshold * 0.15, distance * 0.2);
  return distance < threshold * 0.6 && separated ? 'high' : 'low';
}

/**
 * Recognize a gesture sequence against trained templates
 */
export function recognizeGesture(
  liveFrames: Landmark[][],
  templates: SignTemplate[],
  config: RecognitionConfig = DEFAULT_CONFIG
): RecognitionResult {
  const { threshold, minSamples, normalizeLength, maxFrames } = effectiveConfig(config);
  const usableLiveFrames = usableSequence(liveFrames);
  if (usableLiveFrames.length < 3) {
    return {
      signId: null,
      label: '',
      meaning: '',
      confidence: 'unknown',
      distance: Infinity,
      allScores: [],
    };
  }

  if (templates.length === 0) {
    return {
      signId: null,
      label: '',
      meaning: 'No trained signs available',
      confidence: 'unknown',
      distance: Infinity,
      allScores: [],
    };
  }

  // Extract features from live frames
  const liveFeatures = sequenceFeatures(usableLiveFrames.slice(-maxFrames));
  const resampledLive = resampleSequence(liveFeatures, normalizeLength);

  // Check if any sign has enough samples
  const validTemplates = templates.map(template => ({
    ...template,
    samples: template.samples.map(sample => usableSequence(sample.frames))
      .filter(frames => frames.length >= 3 && frames[0].length === usableLiveFrames[0].length),
  })).filter(template => template.samples.length >= minSamples);
  if (validTemplates.length === 0) {
    return {
      signId: null,
      label: '',
      meaning: `Need ${minSamples}+ samples per sign for recognition`,
      confidence: 'unknown',
      distance: Infinity,
      allScores: [],
    };
  }

  // Compute DTW distance to each template's samples
  const allScores: Array<{ signId: string; label: string; distance: number }> = [];

  for (const template of validTemplates) {
    let bestDistance = Infinity;

    for (const sample of template.samples) {
      const sampleFeatures = sequenceFeatures(sample);
      const resampledSample = resampleSequence(sampleFeatures, normalizeLength);
      const distance = dtwDistance(resampledLive, resampledSample);
      bestDistance = Math.min(bestDistance, distance);
    }

    allScores.push({
      signId: template.id,
      label: template.label,
      distance: bestDistance,
    });
  }

  // Sort by distance (best match first)
  const rankedScores = allScores
    .filter((score) => Number.isFinite(score.distance))
    .sort((a, b) => a.distance - b.distance);

  const bestMatch = rankedScores[0];
  const secondBest = rankedScores[1];
  if (!bestMatch) {
    return {
      signId: null,
      label: '',
      meaning: 'No valid training samples found',
      confidence: 'unknown',
      distance: Infinity,
      allScores: [],
    };
  }

  const confidence = matchConfidence(bestMatch.distance, secondBest?.distance ?? Infinity, threshold);
  let recognizedSignId: string | null = null;
  let recognizedLabel = '';
  let recognizedMeaning = '';

  if (confidence !== 'unknown') {
    recognizedSignId = bestMatch.signId;
    const template = templates.find((t) => t.id === bestMatch.signId);
    recognizedLabel = template?.label || bestMatch.label;
    recognizedMeaning = template?.meaning || '';
  } else {
    recognizedMeaning = "I don't recognize this sign";
  }

  return {
    signId: recognizedSignId,
    label: recognizedLabel,
    meaning: recognizedMeaning,
    confidence,
    distance: bestMatch.distance,
    allScores: rankedScores,
  };
}

/**
 * Leave one recording out, then remove the whole expected class. The second
 * check measures confusion inside this library, not real-world unknown recall.
 * Prepare each trajectory once and retain only the nearest two competing signs.
 */
export function evaluateVocabulary(
  templates: SignTemplate[],
  config: RecognitionConfig = DEFAULT_CONFIG,
  progress?: (percent: number) => void,
): VocabularyEvaluation {
  const { threshold, normalizeLength, maxFrames } = effectiveConfig(config);
  const eligible = templates.flatMap(template => {
    const usable = template.samples.map((sample, index) => ({
      index: index + 1, frames: usableSequence(sample.frames),
    })).filter(({frames}) => frames.length >= 3);
    if (usable.length < 2 || !usable.every(u => u.frames[0].length === usable[0].frames[0].length)) return [];
    return [{ id: template.id, label: template.label, size: usable[0].frames[0].length, usable }];
  });

  type Near = { owner: number; distance: number };
  const samples = eligible.map((item, owner) => item.usable.map(({frames,index}) => {
    const saved = resampleSequence(sequenceFeatures(frames), normalizeLength);
    // A long live query is trimmed by recognizeGesture. A stored reference is not.
    const query = frames.length > maxFrames
      ? resampleSequence(sequenceFeatures(frames.slice(-maxFrames)), normalizeLength) : saved;
    return { index, owner, saved, query, own: Infinity, others: [] as Near[] };
  }));
  type Probe = typeof samples[number][number];
  function observe(probe: Probe, owner: number, distance: number) {
    if (!Number.isFinite(distance)) return;
    if (probe.owner === owner) {
      probe.own = Math.min(probe.own, distance);
      return;
    }
    const others = probe.others;
    const existing = others.find(row => row.owner === owner);
    if (existing) existing.distance = Math.min(existing.distance, distance);
    else others.push({ owner, distance });
    others.sort((a,b) => a.distance - b.distance || a.owner - b.owner);
    if (others.length > 2) others.pop();
  }

  const bySize = new Map<number, Probe[]>();
  for (const [i,item] of eligible.entries()) {
    if (!bySize.has(item.size)) bySize.set(item.size, []);
    bySize.get(item.size)!.push(...samples[i]);
  }
  const comparable = [...bySize.values()].filter(group => group.some(s => s.owner !== group[0].owner));
  const pairs = comparable.reduce((n,g) => n + g.length*(g.length-1)/2, 0);
  let done = 0, last = -1;
  for (const group of comparable) {
    for (let i = 0; i < group.length-1; i++) {
      const a = group[i];
      for (let j = i+1; j < group.length; j++) {
        const b = group[j];
        const distance = dtwDistance(a.query, b.saved);
        observe(a,b.owner,distance);
        // Symmetric DTW unless at least one query was shortened.
        observe(b,a.owner,a.query === a.saved && b.query === b.saved
          ? distance : dtwDistance(b.query, a.saved));
      }
      done += group.length-i-1;
      const percent = Math.floor(done*100/pairs);
      if (percent > last) progress?.(percent);
      last = percent;
    }
  }
  if (!pairs) progress?.(100);

  const perSign = eligible.map(({id,label,size}, owner) => {
    const alternatives = eligible.filter(item => item.size === size && item.id !== id).length;
    const reviewExamples: number[] = [];
    const conflicts = new Map<number,number>();
    const excluded = new Map<number,number>();
    let tested = 0, correct = 0, ambiguous = 0, wrong = 0, unknown = 0, withoutClassMatches = 0;
    if (alternatives) for (const sample of samples[owner]) {
      const [other, next] = sample.others;
      const competitor = other?.distance ?? Infinity;
      const runnerUp = next?.distance ?? Infinity;
      const isOwn = sample.own <= competitor;
      const confidence = matchConfidence(Math.min(sample.own, competitor),
        isOwn ? competitor : Math.min(sample.own, runnerUp), threshold);
      tested++;
      if (confidence === 'high' && isOwn) correct++;
      else {
        reviewExamples.push(sample.index);
        if (confidence === 'unknown') unknown++;
        else if (confidence === 'low') ambiguous++;
        else wrong++;
      }
      // If this sign were absent, would another template pass the strong-match gate?
      if (other && matchConfidence(competitor, runnerUp, threshold) === 'high') {
        withoutClassMatches++;
        excluded.set(other.owner, (excluded.get(other.owner) ?? 0)+1);
      }
      if (other && competitor < threshold && (confidence === 'low' || !isOwn)) {
        conflicts.set(other.owner, (conflicts.get(other.owner) ?? 0)+1);
      }
    }
    const list = (counts: Map<number,number>) => [...counts].map(([index,count]) => ({
      signId: eligible[index].id, label: eligible[index].label, count,
    })).sort((a,b) => b.count - a.count || a.signId.localeCompare(b.signId));
    return { signId:id, label, tested, correct, ambiguous, wrong, unknown, alternatives,
      confusions: list(conflicts), withoutClassConfusions: list(excluded),
      unopposed:samples[owner].length - tested, withoutClassMatches, reviewExamples,
      accuracyPercent: tested ? Math.round(correct/tested*100) : 0 };
  });

  const total = (key: 'tested'|'correct'|'wrong'|'unknown'|'ambiguous'|'unopposed'|'withoutClassMatches') =>
    perSign.reduce((n,row) => n+row[key], 0);
  const testedSamples = total('tested'), correctSamples = total('correct');
  return {
    testedSamples, correctSamples, ambiguousSamples:total('ambiguous'), unknownSamples:total('unknown'),
    wrongSamples:total('wrong'), unopposedSamples:total('unopposed'), withoutClassMatches:total('withoutClassMatches'),
    accuracyPercent: testedSamples ? Math.round(correctSamples/testedSamples*100) : 0,
    classes: eligible.length, perSign,
  };
}

/**
 * Validate if a recording has sufficient quality for training
 */
export function validateTrainingSample(frames: Landmark[][]): { valid: boolean; issues: string[] } {
  const issues: string[] = [];

  if (frames.length < 5) {
    issues.push('Too few frames (minimum 5)');
  }

  if (frames.length > 120) {
    issues.push('Too many frames (maximum 120, ~3 seconds at 30fps)');
  }

  // Check hand visibility
  let visibleFrames = 0;
  let malformedFrames = 0;
  for (const frame of frames) {
    if (isValidLandmarkFrame(frame)) {
      const wrist = frame[0];
      if (wrist && (wrist.visibility === undefined || wrist.visibility > 0.5)) {
        visibleFrames++;
      }
    } else {
      malformedFrames++;
    }
  }

  if (malformedFrames > frames.length * 0.3)
    issues.push('Invalid landmark data in too many frames');
  if (new Set(frames.filter(isValidLandmarkFrame).map(frame => frame.length)).size > 1)
    issues.push('Use the same number of hands for the entire example');

  const visibilityRatio = visibleFrames / frames.length;
  if (visibilityRatio < 0.7) {
    issues.push(`Low hand visibility (${Math.round(visibilityRatio * 100)}% frames)`);
  }

  // Static handshapes are valid signs too; do not reject a steady pose as a bad sample.

  return {
    valid: issues.length === 0,
    issues,
  };
}
