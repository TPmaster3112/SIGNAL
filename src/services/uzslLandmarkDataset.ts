export interface UzslLandmarkFrame {
  timestampMs: number;
  handCount: number;
  landmarks: number[];
}

export interface UzslAnnotatedSegment {
  kind: 'sign' | 'transition' | 'non-sign';
  gloss: string;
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

  dataset.utterances.forEach((utterance, utteranceIndex) => {
    const prefix = `utterances[${utteranceIndex}]`;
    if (!utterance || typeof utterance !== 'object') {
      errors.push(`${prefix} must be an object`);
      return;
    }
    if (!utterance.participantId?.trim()) errors.push(`${prefix}.participantId is required`);
    if (!utterance.sessionId?.trim()) errors.push(`${prefix}.sessionId is required`);
    if (utterance.language !== 'uzsl') errors.push(`${prefix}.language must be uzsl`);
    if (utterance.consentConfirmed !== true) errors.push(`${prefix}.consentConfirmed must be true`);
    if (utterance.boundaryMethod !== 'human-marked') errors.push(`${prefix}.boundaryMethod must be human-marked`);
    if (!Array.isArray(utterance.frames) || utterance.frames.length < 2) {
      errors.push(`${prefix} must contain at least two frames`);
      return;
    }

    let lastTimestamp = -Infinity;
    utterance.frames.forEach((frame, frameIndex) => {
      if (!Number.isFinite(frame.timestampMs) || frame.timestampMs < 0 || frame.timestampMs <= lastTimestamp) {
        errors.push(`${prefix}.frames[${frameIndex}].timestampMs must be finite and strictly increasing`);
      }
      lastTimestamp = frame.timestampMs;
      if (!Number.isInteger(frame.handCount) || frame.handCount < 0 || frame.handCount > 2) {
        errors.push(`${prefix}.frames[${frameIndex}].handCount must be between 0 and 2`);
      }
      if (!Array.isArray(frame.landmarks) || frame.landmarks.length !== 1662 ||
          !frame.landmarks.every(Number.isFinite)) {
        errors.push(`${prefix}.frames[${frameIndex}].landmarks must contain 1662 finite numbers`);
      }
    });

    if (!Array.isArray(utterance.segments) || utterance.segments.length === 0) {
      errors.push(`${prefix} must contain at least one annotated segment`);
      return;
    }
    let nextStart = 0;
    utterance.segments.forEach((segment, segmentIndex) => {
      if (!['sign', 'transition', 'non-sign'].includes(segment.kind)) {
        errors.push(`${prefix}.segments[${segmentIndex}].kind must be sign, transition, or non-sign`);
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
      } else if (segment.kind === 'sign') {
        const signFrames = utterance.frames.slice(segment.startFrame, segment.endFrame);
        if (signFrames.length < 8) errors.push(`${prefix}.segments[${segmentIndex}] sign needs at least 8 frames`);
        if (signFrames.length && signFrames.filter((frame) => frame.handCount > 0).length / signFrames.length < 0.75) {
          errors.push(`${prefix}.segments[${segmentIndex}] hands must be detected in at least 75% of sign frames`);
        }
      }
      nextStart = segment.endFrame;
    });
    if (nextStart !== utterance.frames.length) errors.push(`${prefix}.segments must cover every frame`);
  });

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

export interface UzslManifestClassEntry {
  id: string;
  gloss: string;
  reviewedBy: string;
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
  if (manifest.language !== 'uzsl') errors.push('Class manifest language must be uzsl');
  if (!manifest.reviewedBy?.trim()) errors.push('Class manifest reviewedBy is required');
  if (!Array.isArray(manifest.classes) || manifest.classes.length === 0) {
    errors.push('Class manifest must contain at least one class');
    return errors;
  }

  const seenIds = new Set<string>();
  const baselineSet = new Set(baselineIds);

  manifest.classes.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`classes[${index}] must be an object`);
      return;
    }
    if (!entry.id?.trim() || !entry.gloss?.trim() || !entry.reviewedBy?.trim()) {
      errors.push(`classes[${index}] must include non-empty id, gloss, and reviewedBy`);
      return;
    }
    if (seenIds.has(entry.id)) {
      errors.push(`Duplicate class id in manifest: ${entry.id}`);
    }
    seenIds.add(entry.id);

    if (!baselineSet.has(entry.id)) {
      if (entry.reviewStatus !== 'approved' || !entry.description?.trim()) {
        errors.push(`Expanded class ${entry.id} requires reviewStatus="approved" and description`);
      }
    }
  });

  if (baselineIds.length > 0 && manifest.classes.length >= baselineIds.length) {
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

  const blockingReasons: string[] = [];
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
    isReadyForTraining: blockingReasons.length === 0 && coverage.signSegmentCount > 0,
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
