// The baseline uses x/y of face point 17 as its reference. Missing points
// are zero-filled by the recorder. Test the values as seen by float32 inputs.
const present = (n: number) => Number.isFinite(n) && Math.fround(n) !== 0;

export function hasFaceReference(values?: ArrayLike<number>): boolean {
  return values?.length === 1662 && (present(values[51]) || present(values[52]));
}

/** A brief face detection can fall between the 32 times sampled for the model.
 * Interpolate just its two channels here. The clip path also checks its final buffer. */
export function hasSampledFaceReference(frames: readonly UzslLandmarkFrame[]): boolean {
  if (frames.length < 2 || frames.some(f => !Number.isFinite(f?.timestampMs) ||
      !Array.isArray(f.landmarks) || f.landmarks.length !== 1662)) return false;
  const first = frames[0], last = frames[frames.length - 1];
  if (hasFaceReference(first.landmarks) || hasFaceReference(last.landmarks)) return true;
  const step = (last.timestampMs - first.timestampMs) / 31;
  let right = 1;
  for (let i = 1; i < 31; i++) {
    const t = first.timestampMs + step * i;
    while (right < frames.length - 1 && frames[right].timestampMs < t) right++;
    const a = frames[right-1], b = frames[right];
    const w = (t - a.timestampMs) / (b.timestampMs - a.timestampMs);
    for (const col of [51, 52]) {
      if (present(Math.fround(a.landmarks[col]) * (1-w) + Math.fround(b.landmarks[col]) * w)) return true;
    }
  }
  return false;
}

export function handSlotCount(values: number[]): number {
  // Each hand has 21 XYZ triples. The baseline and compact clip only see XY.
  const visible = (start: number) => {
    for (let i = start; i < start + 63; i += 3) {
      if (present(values[i]) || present(values[i + 1])) return true;
    }
    return false;
  };
  return Number(visible(1536)) + Number(visible(1599));
}

export const MISSING_FACE_REFERENCE = 'Не виден ориентир лица. Держите лицо и руки в кадре во время жеста.';

export interface UzslLandmarkFrame {
  timestampMs: number;
  handCount: number;
  landmarks: number[];
}

export interface UzslAnnotatedSegment {
  kind: 'sign' | 'transition' | 'non-sign';
  gloss: string;
  /** Captured definition of an expanded sign, independent of later additions. */
  definitionSha256?: string;
  startFrame: number;
  endFrame: number;
}

export interface UzslLandmarkUtterance {
  id: string;
  createdAt: string;
  language: 'uzsl';
  participantId: string;
  sessionId: string;
  consentConfirmed: true;
  /** Evaluation-only captures can never enter the training intake. Legacy exports are candidates only. */
  purpose?: 'collection' | 'research-evaluation' | 'baseline-evaluation';
  source: 'SIGNAL browser landmark recorder';
  boundaryMethod: 'human-marked';
  nominalSampleRateHz: 10;
  /** Optional explicit authorization references resolved by the dataset integrity layer. */
  sourceId?: string;
  permissionId?: string;
  consentRecordId?: string;
  frames: UzslLandmarkFrame[];
  segments: UzslAnnotatedSegment[];
}

export interface UzslLandmarkDataset {
  schema: 'signal.uzsl.landmarks';
  schemaVersion: 1;
  exportedAt: string;
  vectorSize: 1662;
  utterances: UzslLandmarkUtterance[];
}

export function validateUzslLandmarkDataset(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['Dataset must be an object'];
  const dataset = value as Partial<UzslLandmarkDataset>;
  if (dataset.schema !== 'signal.uzsl.landmarks' || dataset.schemaVersion !== 1) {
    errors.push('Unsupported dataset schema/version');
  }
  if (dataset.vectorSize !== 1662) errors.push('vectorSize must be 1662');
  if (!Array.isArray(dataset.utterances) || dataset.utterances.length === 0) {
    errors.push('Dataset must contain at least one utterance');
    return errors;
  }

  const seen = new Set<string>();
  const firstPurpose = dataset.utterances[0]?.purpose;
  let totalFrames = 0;
  dataset.utterances.forEach((utterance, utteranceIndex) => {
    const prefix = `utterances[${utteranceIndex}]`;
    if (!utterance || typeof utterance !== 'object') {
      errors.push(`${prefix} must be an object`);
      return;
    }
    if (typeof utterance.id !== 'string' || !utterance.id.trim() || seen.has(utterance.id)) {
      errors.push(`${prefix}.id must be present and unique`);
    }
    seen.add(utterance.id);
    if (utterance.nominalSampleRateHz !== 10 || utterance.source !== 'SIGNAL browser landmark recorder') {
      errors.push(`${prefix} must come from the 10 FPS SIGNAL recorder`);
    }
    if (typeof utterance.participantId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/.test(utterance.participantId)) errors.push(`${prefix}.participantId is required`);
    if (typeof utterance.sessionId !== 'string' || !/^[A-Za-z0-9_-]{3,60}$/.test(utterance.sessionId)) errors.push(`${prefix}.sessionId is required`);
    if (utterance.language !== 'uzsl') errors.push(`${prefix}.language must be uzsl`);
    if ((utterance.purpose !== undefined && utterance.purpose !== 'collection' &&
         utterance.purpose !== 'research-evaluation' && utterance.purpose !== 'baseline-evaluation') || utterance.purpose !== firstPurpose) {
      errors.push(`${prefix} invalid or mixed recording purpose`);
    }
    if (utterance.consentConfirmed !== true) errors.push(`${prefix}.consentConfirmed must be true`);
    if (utterance.boundaryMethod !== 'human-marked') errors.push(`${prefix}.boundaryMethod must be human-marked`);
    if (!Array.isArray(utterance.frames) || utterance.frames.length < 2) {
      errors.push(`${prefix} must contain at least two frames`);
      return;
    }

    totalFrames += utterance.frames.length;
    if (utterance.frames.length > 300) errors.push(`${prefix} exceeds 300 frames`);
    let lastTimestamp = -Infinity;
    utterance.frames.forEach((frame, frameIndex) => {
      if (!frame || typeof frame !== 'object') {
        errors.push(`${prefix}.frames[${frameIndex}] must be an object`);
        return;
      }
      if (!Number.isSafeInteger(frame.timestampMs) || frame.timestampMs < 0 || frame.timestampMs <= lastTimestamp) {
        errors.push(`${prefix}.frames[${frameIndex}].timestampMs must be finite and strictly increasing`);
      }
      if (frame.timestampMs - lastTimestamp < 100) errors.push(`${prefix} exceeds 10 FPS`);
      lastTimestamp = frame.timestampMs;
      if (!Number.isInteger(frame.handCount) || frame.handCount < 0 || frame.handCount > 2) {
        errors.push(`${prefix}.frames[${frameIndex}].handCount must be between 0 and 2`);
      }
      if (!Array.isArray(frame.landmarks) || frame.landmarks.length !== 1662 ||
          !frame.landmarks.every((v) => Number.isFinite(v) && Math.abs(v) <= 3.4e38)) {
        errors.push(`${prefix}.frames[${frameIndex}].landmarks must contain 1662 finite numbers`);
      } else {
        const count = handSlotCount(frame.landmarks);
        if (count !== frame.handCount) errors.push(`${prefix}.frames[${frameIndex}] handCount conflicts with hand landmarks`);
      }
    });

    if (!Array.isArray(utterance.segments) || utterance.segments.length === 0) {
      errors.push(`${prefix} must contain at least one annotated segment`);
      return;
    }
    let nextStart = 0;
    utterance.segments.forEach((segment, segmentIndex) => {
      if (!segment || typeof segment.gloss !== 'string' || segment.gloss !== segment.gloss.trim()) {
        errors.push(`${prefix}.segments[${segmentIndex}] invalid gloss`);
        return;
      }
      if (!['sign', 'transition', 'non-sign'].includes(segment.kind)) {
        errors.push(`${prefix}.segments[${segmentIndex}].kind must be sign, transition, or non-sign`);
      }
      if (segment.definitionSha256 !== undefined && (segment.kind !== 'sign' ||
          typeof segment.definitionSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(segment.definitionSha256))) {
        errors.push(`${prefix}.segments[${segmentIndex}] invalid sign definition digest`);
      }
      if (segment.kind === 'sign' && !segment.gloss?.trim()) {
        errors.push(`${prefix}.segments[${segmentIndex}].gloss is required for signs`);
      }
      if (segment.kind !== 'sign' && segment.gloss?.trim()) {
        errors.push(`${prefix}.segments[${segmentIndex}].gloss must be empty for transitions and non-sign movement`);
      }
      if (!Number.isInteger(segment.startFrame) || segment.startFrame !== nextStart ||
          !Number.isInteger(segment.endFrame) || segment.endFrame <= segment.startFrame ||
          segment.endFrame > utterance.frames.length) {
        errors.push(`${prefix}.segments[${segmentIndex}] must form a valid contiguous frame range`);
      } else if (segment.endFrame - segment.startFrame < 2) {
        errors.push(`${prefix}.segments[${segmentIndex}] needs at least 2 frames`);
      } else if (segment.kind === 'sign') {
        const signFrames = utterance.frames.slice(segment.startFrame, segment.endFrame);
        if (signFrames.length < 8) errors.push(`${prefix}.segments[${segmentIndex}] sign needs at least 8 frames`);
        if (utterance.purpose !== 'research-evaluation' && utterance.purpose !== 'baseline-evaluation' && !hasSampledFaceReference(signFrames)) {
          errors.push(`${prefix}.segments[${segmentIndex}] missing face landmark 17 reference`);
        }
        const visible = signFrames.filter((frame) => frame?.handCount > 0).length;
        if (visible < 8) errors.push(`${prefix}.segments[${segmentIndex}] needs 8 visible frames`);
        if (signFrames.length && visible / signFrames.length < 0.75) {
          errors.push(`${prefix}.segments[${segmentIndex}] hands must be detected in at least 75% of sign frames`);
        }
      }
      nextStart = segment.endFrame;
    });
    if (nextStart !== utterance.frames.length) errors.push(`${prefix}.segments must cover every frame`);
  });

  if (totalFrames > 600) errors.push('A single recorder export cannot exceed 600 frames');
  return errors;
}

export function buildUzslLandmarkDataset(utterances: UzslLandmarkUtterance[], exportedAt = new Date().toISOString()): UzslLandmarkDataset {
  return {
    schema: 'signal.uzsl.landmarks',
    schemaVersion: 1,
    exportedAt,
    vectorSize: 1662,
    utterances,
  };
}

export type UzslFrameRange = Pick<UzslAnnotatedSegment, 'startFrame' | 'endFrame'>;

/** Only operate on local drafts. The end is exclusive and both indices refer
 * to the original recording so changing or undoing a selection is lossless. */
export function selectSignFrames(draft: UzslLandmarkUtterance, range: UzslFrameRange): UzslLandmarkUtterance {
  const [segment] = draft.segments;
  if (draft.segments.length !== 1 || segment.kind !== 'sign' || segment.startFrame !== 0 ||
      segment.endFrame !== draft.frames.length || draft.frames.length > 300 ||
      draft.permissionId !== undefined || draft.consentRecordId !== undefined || draft.sourceId !== undefined) {
    throw new Error('Изменить границы можно только у локального черновика одного жеста.');
  }
  const { startFrame, endFrame } = range;
  if (!Number.isInteger(startFrame) || !Number.isInteger(endFrame) ||
      startFrame < 0 || endFrame > draft.frames.length || endFrame - startFrame < 8) {
    throw new Error('Выберите не менее 8 кадров в пределах записи.');
  }
  const frames = draft.frames.slice(startFrame, endFrame);
  const visible = frames.filter(frame => frame.handCount > 0).length;
  if (visible < 8 || visible < frames.length * .75) {
    throw new Error('Руки должны быть видны минимум в 8 кадрах и в 75% выбранного отрезка.');
  }
  if (draft.purpose !== 'research-evaluation' && draft.purpose !== 'baseline-evaluation' && !hasSampledFaceReference(frames)) {
    throw new Error(MISSING_FACE_REFERENCE);
  }
  const selected = {
    ...draft, frames, segments: [{ ...segment, startFrame: 0, endFrame: frames.length }],
  };
  // Check original timestamps too. Rebasing must not hide a negative time.
  if (validateUzslLandmarkDataset(buildUzslLandmarkDataset([selected])).length) {
    throw new Error('Некорректные данные записи. Проверьте кадры и повторите попытку.');
  }
  const origin = frames[0].timestampMs;
  selected.frames = frames.map(frame => ({ ...frame, timestampMs: frame.timestampMs - origin }));
  return selected;
}

export interface UzslManifestClassEntry {
  id: string;
  gloss: string;
  reviewedBy: string;
  evaluationOnly?: boolean;
  reviewStatus?: 'approved' | 'pending' | 'rejected';
  description?: string;
  outputIndex?: number;
}

export interface UzslClassManifest {
  schema: 'signal.uzsl.class-manifest';
  schemaVersion: 1;
  language: 'uzsl';
  modelVersion?: string;
  reviewedBy: string;
  baselineCheckpointSha256?: string;
  preprocessingContract?: {rawVectorSize: number; sequenceFrames: number; channels: number};
  classes: UzslManifestClassEntry[];
}

export function validateUzslClassManifest(
  value: unknown,
  baselineIds: readonly string[] = []
): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['Manifest must be an object'];
  const manifest = value as Partial<UzslClassManifest>;
  if (manifest.schema !== 'signal.uzsl.class-manifest' || manifest.schemaVersion !== 1) {
    errors.push('Unsupported class manifest schema/version');
  }
  if ('synthetic' in manifest && manifest.synthetic !== false) errors.push('Synthetic class manifest');
  if (manifest.baselineCheckpointSha256 !== undefined &&
      manifest.baselineCheckpointSha256 !== 'af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065') {
    errors.push('Incorrect baseline checkpoint digest');
  }
  const contract = manifest.preprocessingContract;
  if (contract !== undefined && (contract?.rawVectorSize !== 1662 || contract?.sequenceFrames !== 32 ||
      contract?.channels !== 708 || Object.keys(contract).length !== 3)) {
    errors.push('Incompatible preprocessing contract');
  }
  if (manifest.language !== 'uzsl') errors.push('Class manifest language must be uzsl');
  if (typeof manifest.reviewedBy !== 'string' || !manifest.reviewedBy.trim() || manifest.reviewedBy.startsWith('REPLACE_')) errors.push('Class manifest reviewedBy is required');
  if (!Array.isArray(manifest.classes) || manifest.classes.length === 0) {
    errors.push('Class manifest must contain at least one class');
    return errors;
  }

  const seenIds = new Set<string>();
  const baselineSet = new Set(baselineIds);

  let withheld = false;
  manifest.classes.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`classes[${index}] must be an object`);
      return;
    }
    if (typeof entry.id !== 'string' || !/^[a-z0-9_']{1,128}$/.test(entry.id) ||
        typeof entry.gloss !== 'string' || !entry.gloss.trim() ||
        typeof entry.reviewedBy !== 'string' || !entry.reviewedBy.trim() || entry.reviewedBy.startsWith('REPLACE_')) {
      errors.push(`classes[${index}] must include non-empty id, gloss, and reviewedBy`);
      return;
    }
    if (entry.outputIndex !== undefined && entry.outputIndex !== index) {
      errors.push(`classes[${index}].outputIndex does not match position`);
    }
    if (entry.evaluationOnly !== undefined && typeof entry.evaluationOnly !== 'boolean') {
      errors.push('evaluationOnly must be boolean');
    }
    if (entry.evaluationOnly) {
      withheld = true;
      if (baselineSet.has(entry.id)) errors.push('Baseline classes cannot be withheld');
    } else if (withheld) errors.push('Evaluation-only labels must form a suffix');
    if (seenIds.has(entry.id)) {
      errors.push(`Duplicate class id in manifest: ${entry.id}`);
    }
    seenIds.add(entry.id);

    if (baselineSet.has(entry.id) && entry.reviewStatus !== undefined && entry.reviewStatus !== 'approved') {
      errors.push(`Baseline class ${entry.id} has not been approved`);
    }
    if (!baselineSet.has(entry.id)) {
      if (entry.reviewStatus !== 'approved' || typeof entry.description !== 'string' || !entry.description.trim()) {
        errors.push(`Expanded class ${entry.id} requires reviewStatus="approved" and description`);
      }
    }
  });

  if (baselineIds.length > 0) {
    const prefixMatches = baselineIds.every(
      (id, index) => manifest.classes?.[index]?.id === id
    );
    if (!prefixMatches) {
      errors.push('Manifest must preserve the exact baseline class IDs and order as a prefix');
    }
  }

  return errors;
}

export interface UzslClassCoverageEntry {
  id: string;
  segmentCount: number;
  participantCount: number;
  participants: string[];
  meanFrames: number;
  handDetectionRate: number;
}

export interface UzslDatasetCoverageReport {
  utteranceCount: number;
  frameCount: number;
  segmentCount: number;
  signSegmentCount: number;
  transitionSegmentCount: number;
  nonSignSegmentCount: number;
  participantIds: string[];
  meetsMinParticipants: boolean;
  classCoverage: Record<string, UzslClassCoverageEntry>;
  missingManifestClasses: string[];
}

export function generateUzslDatasetCoverageReport(
  dataset: UzslLandmarkDataset,
  manifest?: UzslClassManifest
): UzslDatasetCoverageReport {
  const participantSet = new Set<string>();
  let frameCount = 0;
  let segmentCount = 0;
  let signSegmentCount = 0;
  let transitionSegmentCount = 0;
  let nonSignSegmentCount = 0;

  const classStats = new Map<
    string,
    {
      segments: number;
      participants: Set<string>;
      totalFrames: number;
      framesWithHands: number;
    }
  >();

  for (const utterance of dataset.utterances) {
    if (utterance.participantId?.trim()) {
      participantSet.add(utterance.participantId.trim());
    }
    frameCount += utterance.frames.length;
    for (const segment of utterance.segments) {
      segmentCount += 1;
      if (segment.kind === 'transition') {
        transitionSegmentCount += 1;
        continue;
      }
      if (segment.kind === 'non-sign') {
        nonSignSegmentCount += 1;
        continue;
      }
      signSegmentCount += 1;
      const segFrames = utterance.frames.slice(segment.startFrame, segment.endFrame);
      const handsFrames = segFrames.filter((frame) => frame.handCount > 0).length;
      const entry = classStats.get(segment.gloss) || {
        segments: 0,
        participants: new Set<string>(),
        totalFrames: 0,
        framesWithHands: 0,
      };
      entry.segments += 1;
      if (utterance.participantId?.trim()) {
        entry.participants.add(utterance.participantId.trim());
      }
      entry.totalFrames += segFrames.length;
      entry.framesWithHands += handsFrames;
      classStats.set(segment.gloss, entry);
    }
  }

  const classCoverage: Record<string, UzslClassCoverageEntry> = {};
  for (const [id, stat] of classStats.entries()) {
    classCoverage[id] = {
      id,
      segmentCount: stat.segments,
      participantCount: stat.participants.size,
      participants: [...stat.participants].sort(),
      meanFrames: stat.segments > 0 ? Number((stat.totalFrames / stat.segments).toFixed(2)) : 0,
      handDetectionRate:
        stat.totalFrames > 0 ? Number((stat.framesWithHands / stat.totalFrames).toFixed(4)) : 0,
    };
  }

  const missingManifestClasses = manifest
    ? manifest.classes
        .map((c) => c.id)
        .filter((id) => !classCoverage[id] || classCoverage[id].segmentCount === 0)
    : [];

  const participantIds = [...participantSet].sort();

  return {
    utteranceCount: dataset.utterances.length,
    frameCount,
    segmentCount,
    signSegmentCount,
    transitionSegmentCount,
    nonSignSegmentCount,
    participantIds,
    meetsMinParticipants: participantIds.length >= 3,
    classCoverage,
    missingManifestClasses,
  };
}

export interface UzslDatasetReadinessRequirements {
  minParticipants?: number;
  minSamplesPerClass?: number;
  minSignFrames?: number;
  targetSequenceFrames?: number;
}

export interface UzslDatasetReadinessReport {
  isReadyForTraining: boolean;
  expectedSampleCount: number;
  observedSignSamples: number;
  participantCoverage: {
    distinctParticipants: number;
    requiredParticipants: number;
    meetsRequirement: boolean;
  };
  classBalance: {
    minClassSamples: number;
    maxClassSamples: number;
    imbalanceRatio: number | null;
    underrepresentedClasses: string[];
  };
  sequenceLengthValidation: {
    minFramesObserved: number;
    maxFramesObserved: number;
    meanFramesObserved: number;
    shortSegmentsCount: number;
    targetSequenceFrames: number;
  };
  landmarkShapeValidation: {
    expectedVectorSize: 1662;
    validVectorFrames: number;
    invalidVectorFrames: number;
    allFramesValidShape: boolean;
  };
  provenanceValidation: {
    allConsented: boolean;
    allHumanMarked: boolean;
    allSignalRecorderSource: boolean;
    issues: string[];
  };
  missingManifestClasses: string[];
  blockingReasons: string[];
}

export function generateUzslDatasetReadinessReport(
  dataset: UzslLandmarkDataset,
  manifest?: UzslClassManifest,
  requirements: UzslDatasetReadinessRequirements = {}
): UzslDatasetReadinessReport {
  const minParticipants = requirements.minParticipants ?? 3;
  const minSamplesPerClass = requirements.minSamplesPerClass ?? 15;
  const minSignFrames = requirements.minSignFrames ?? 8;
  const targetSequenceFrames = requirements.targetSequenceFrames ?? 32;

  const coverage = generateUzslDatasetCoverageReport(dataset, manifest);
  const targetClassIds = manifest
    ? manifest.classes.map((c) => c.id)
    : Object.keys(coverage.classCoverage);
  const expectedSampleCount = targetClassIds.length * minSamplesPerClass;

  let validVectorFrames = 0;
  let invalidVectorFrames = 0;
  let allConsented = true;
  let allHumanMarked = true;
  let allSignalRecorderSource = true;
  const provenanceIssues: string[] = [];

  let minFramesObserved = Infinity;
  let maxFramesObserved = 0;
  let totalSignFrames = 0;
  let shortSegmentsCount = 0;

  dataset.utterances.forEach((utterance, idx) => {
    if (utterance.consentConfirmed !== true) {
      allConsented = false;
      provenanceIssues.push(`utterances[${idx}] missing consentConfirmed=true`);
    }
    if (utterance.boundaryMethod !== 'human-marked') {
      allHumanMarked = false;
      provenanceIssues.push(`utterances[${idx}] boundaryMethod is not human-marked`);
    }
    if (utterance.source !== 'SIGNAL browser landmark recorder') {
      allSignalRecorderSource = false;
      provenanceIssues.push(`utterances[${idx}] unexpected source: ${utterance.source}`);
    }

    for (const frame of utterance.frames) {
      if (
        Array.isArray(frame.landmarks) &&
        frame.landmarks.length === 1662 &&
        frame.landmarks.every(Number.isFinite)
      ) {
        validVectorFrames += 1;
      } else {
        invalidVectorFrames += 1;
      }
    }

    for (const segment of utterance.segments) {
      if (segment.kind !== 'sign') continue;
      const len = Math.max(0, segment.endFrame - segment.startFrame);
      totalSignFrames += len;
      if (len < minFramesObserved) minFramesObserved = len;
      if (len > maxFramesObserved) maxFramesObserved = len;
      if (len < minSignFrames) shortSegmentsCount += 1;
    }
  });

  const sampleCounts = targetClassIds.map((id) => coverage.classCoverage[id]?.segmentCount ?? 0);
  const minClassSamples = sampleCounts.length ? Math.min(...sampleCounts) : 0;
  const maxClassSamples = sampleCounts.length ? Math.max(...sampleCounts) : 0;
  const imbalanceRatio =
    minClassSamples > 0 ? Number((maxClassSamples / minClassSamples).toFixed(2)) : null;
  const underrepresentedClasses = targetClassIds.filter(
    (id) => (coverage.classCoverage[id]?.segmentCount ?? 0) < minSamplesPerClass
  );

  const blockingReasons: string[] = validateUzslLandmarkDataset(dataset);
  if (dataset.utterances.some(row => row?.purpose === 'research-evaluation' || row?.purpose === 'baseline-evaluation')) {
    blockingReasons.push('Evaluation-only recordings must never enter training');
  }
  if (!manifest) blockingReasons.push('A reviewed class manifest is required');
  else {
    if (Object.keys(coverage.classCoverage).some((id) => !targetClassIds.includes(id))) {
      blockingReasons.push('Unknown class in recordings');
    }
  }
  if (targetClassIds.some((id) => (coverage.classCoverage[id]?.participantCount ?? 0) < minParticipants)) {
    blockingReasons.push('Insufficient participant coverage per class');
  }
  blockingReasons.push('Offline review of provenance, consent and participant splits is required before training');
  if (coverage.participantIds.length < minParticipants) {
    blockingReasons.push(
      `Need at least ${minParticipants} distinct participants (found ${coverage.participantIds.length})`
    );
  }
  if (coverage.missingManifestClasses.length > 0) {
    blockingReasons.push(`${coverage.missingManifestClasses.length} manifest class(es) have 0 samples`);
  }
  if (underrepresentedClasses.length > 0) {
    blockingReasons.push(
      `${underrepresentedClasses.length} class(es) below ${minSamplesPerClass} samples`
    );
  }
  if (invalidVectorFrames > 0) {
    blockingReasons.push(`${invalidVectorFrames} frame(s) have invalid 1662-dim landmark shape`);
  }
  if (shortSegmentsCount > 0) {
    blockingReasons.push(`${shortSegmentsCount} sign segment(s) shorter than ${minSignFrames} frames`);
  }
  if (provenanceIssues.length > 0) {
    blockingReasons.push(`${provenanceIssues.length} provenance issue(s) detected`);
  }

  return {
    isReadyForTraining: false, // Browser capture checks alone never establish training rights.
    expectedSampleCount,
    observedSignSamples: coverage.signSegmentCount,
    participantCoverage: {
      distinctParticipants: coverage.participantIds.length,
      requiredParticipants: minParticipants,
      meetsRequirement: coverage.participantIds.length >= minParticipants,
    },
    classBalance: {
      minClassSamples,
      maxClassSamples,
      imbalanceRatio,
      underrepresentedClasses,
    },
    sequenceLengthValidation: {
      minFramesObserved: minFramesObserved === Infinity ? 0 : minFramesObserved,
      maxFramesObserved,
      meanFramesObserved:
        coverage.signSegmentCount > 0
          ? Number((totalSignFrames / coverage.signSegmentCount).toFixed(2))
          : 0,
      shortSegmentsCount,
      targetSequenceFrames,
    },
    landmarkShapeValidation: {
      expectedVectorSize: 1662,
      validVectorFrames,
      invalidVectorFrames,
      allFramesValidShape: invalidVectorFrames === 0,
    },
    provenanceValidation: {
      allConsented,
      allHumanMarked,
      allSignalRecorderSource,
      issues: provenanceIssues,
    },
    missingManifestClasses: coverage.missingManifestClasses,
    blockingReasons,
  };
}
