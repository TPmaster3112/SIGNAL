import { UZSL_50_WORDS } from '../data/uzslBaselineVocabulary';
import { BASELINE_CHECKPOINT_SHA256 } from './uzslExpansionEngine';
import { canonicalJsonStringify, hashCanonicalObject, sha256Hex } from './uzslHash';
import type {
  UzslConsentRecord,
  UzslDatasetAuthorizationRecords,
  UzslDatasetIntegrityBuildResult,
  UzslDatasetIntegrityInput,
  UzslDatasetIntegrityManifest,
  UzslDatasetQualityReport,
  UzslDatasetSplitName,
  UzslDuplicateSampleGroup,
  UzslIdentityClassEntry,
  UzslIdentityClassManifest,
  UzslManifestConsentReference,
  UzslManifestSampleEntry,
  UzslManifestSourceReference,
  UzslParticipantSplitResult,
  UzslPermissionRecord,
  UzslPreprocessingConfig,
  UzslSampleIntegrityRecord,
  UzslSourceProvenanceRecord,
  UzslSplitPolicy,
} from '../types/uzslDatasetIntegrity';
import { handSlotCount, hasSampledFaceReference, type UzslLandmarkDataset, type UzslLandmarkFrame } from './uzslLandmarkDataset';

export const BASELINE_IDENTITY_REVIEWER = 'uzslr-isolated-dynamic-baseline';
export const BASELINE_IDS = UZSL_50_WORDS.map((w) => w.id);

export const CLASS_ID_RE = /^[a-z0-9_']+$/;
export const PSEUDONYM_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
export const CONCEPT_ID_RE = /^uzsl:concept:[a-z0-9_']+$/;
export const SIGN_DEF_ID_RE = /^uzsl:signdef:v[0-9]+:[a-z0-9_']+$/;
export const SAMPLE_ID_RE = /^uzsl:sample:[a-f0-9]{16}$/;
export const RECOGNITION_CLASS_ID_RE = /^uzsl:recognition-class:[a-z0-9_']+$/;
export const SHA256_RE = /^[a-f0-9]{64}$/;

export const RAW_LANDMARK_VECTOR_SIZE = 1662;
export const MIN_SIGN_FRAMES = 8;
export const MIN_HAND_VISIBILITY_RATIO = 0.75;
export const LANDMARK_QUANTIZATION = 1_000_000;

export const DEFAULT_PREPROCESSING: UzslPreprocessingConfig = {
  schemaVersion: 'mediapipe-holistic-1662-to-32x708-v1',
  rawVectorSize: 1662,
  sequenceFrames: 32,
  featureChannels: 708,
  resampling: 'timestamp_linear',
};

export const DEFAULT_SPLIT_POLICY: UzslSplitPolicy = {
  strategy: 'participant_separated',
  seed: 1729,
  trainRatio: 0.7,
  validationRatio: 0.15,
  testRatio: 0.15,
  allowParticipantLeakage: false,
};

// ---------------------------------------------------------------------------
// Stable identity contract
// ---------------------------------------------------------------------------

export function conceptIdForClass(classId: string): string {
  return `uzsl:concept:${classId}`;
}

export function signDefinitionIdForClass(classId: string, version = 1): string {
  return `uzsl:signdef:v${version}:${classId}`;
}

export function recognitionClassIdForClass(classId: string): string {
  return `uzsl:recognition-class:${classId}`;
}

export function sampleIdFor(datasetId: string, utteranceId: string, segmentIndex: number, classId: string): string {
  const digest = hashCanonicalObject({ datasetId, utteranceId, segmentIndex, classId });
  return `uzsl:sample:${digest.slice(0, 16)}`;
}

export function buildIdentityClassManifest(
  expandedEntries: Array<{
    classId: string;
    gloss: string;
    reviewedBy: string;
    description: string;
    reviewStatus?: 'approved' | 'pending' | 'rejected';
  }> = [],
  options: { manifestVersion?: string; reviewedBy?: string; baselineCheckpointSha256?: string } = {}
): UzslIdentityClassManifest {
  const classes: UzslIdentityClassEntry[] = BASELINE_IDS.map((classId, index) => ({
    outputIndex: index,
    classId,
    dictionaryConceptId: conceptIdForClass(classId),
    signDefinitionId: signDefinitionIdForClass(classId),
    recognitionClassId: recognitionClassIdForClass(classId),
    gloss: classId,
    isBaseline: true,
    reviewStatus: 'approved' as const,
    reviewedBy: options.reviewedBy ?? BASELINE_IDENTITY_REVIEWER,
  }));
  expandedEntries.forEach((entry, offset) => {
    const outputIndex = BASELINE_IDS.length + offset;
    classes.push({
      outputIndex,
      classId: entry.classId,
      dictionaryConceptId: conceptIdForClass(entry.classId),
      signDefinitionId: signDefinitionIdForClass(entry.classId),
      recognitionClassId: recognitionClassIdForClass(entry.classId),
      gloss: entry.gloss,
      isBaseline: false,
      reviewStatus: entry.reviewStatus ?? 'pending',
      reviewedBy: entry.reviewedBy,
      description: entry.description,
    });
  });
  return {
    schema: 'signal.uzsl.identity-class-manifest',
    schemaVersion: 1,
    language: 'uzsl',
    manifestVersion: options.manifestVersion ?? 'baseline-50-identity-v1',
    reviewedBy: options.reviewedBy ?? BASELINE_IDENTITY_REVIEWER,
    baselineCheckpointSha256: options.baselineCheckpointSha256 ?? BASELINE_CHECKPOINT_SHA256,
    classes,
  };
}

export function validateIdentityClassManifest(
  value: unknown,
  baselineIds: readonly string[] = BASELINE_IDS
): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['Identity class manifest must be an object'];
  const manifest = value as Partial<UzslIdentityClassManifest>;
  if (manifest.schema !== 'signal.uzsl.identity-class-manifest' || manifest.schemaVersion !== 1) {
    errors.push('Unsupported identity class manifest schema/version');
  }
  if (manifest.language !== 'uzsl') errors.push('Identity class manifest language must be uzsl');
  if (!manifest.manifestVersion?.trim()) errors.push('Identity class manifest manifestVersion is required');
  if (!manifest.reviewedBy?.trim()) errors.push('Identity class manifest reviewedBy is required');
  if (!manifest.baselineCheckpointSha256 || !SHA256_RE.test(manifest.baselineCheckpointSha256)) {
    errors.push('baselineCheckpointSha256 must be a 64-character hex digest');
  } else if (manifest.baselineCheckpointSha256 !== BASELINE_CHECKPOINT_SHA256) {
    errors.push('baselineCheckpointSha256 does not match the pinned production baseline checkpoint');
  }
  if (!Array.isArray(manifest.classes) || manifest.classes.length === 0) {
    errors.push('Identity class manifest must contain at least one class');
    return errors;
  }
  if (manifest.classes.length < baselineIds.length) {
    errors.push(`Identity class manifest must contain at least ${baselineIds.length} baseline classes`);
  } else if (!baselineIds.every((id, index) => manifest.classes?.[index]?.classId === id)) {
    errors.push('Identity class manifest must preserve the exact baseline class IDs and order as a prefix');
  }

  const seen = {
    classId: new Set<string>(),
    dictionaryConceptId: new Set<string>(),
    signDefinitionId: new Set<string>(),
    recognitionClassId: new Set<string>(),
    outputIndex: new Set<number>(),
  };
  const baselineSet = new Set(baselineIds);

  manifest.classes.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      errors.push(`classes[${index}] must be an object`);
      return;
    }
    if (entry.outputIndex !== index) {
      errors.push(`classes[${index}].outputIndex must equal its position (${index})`);
    }
    if (!CLASS_ID_RE.test(entry.classId ?? '')) {
      errors.push(`classes[${index}].classId is missing or invalid`);
    }
    if (entry.dictionaryConceptId !== conceptIdForClass(entry.classId ?? '')) {
      errors.push(`classes[${index}].dictionaryConceptId is not deterministic for classId`);
    }
    if (entry.signDefinitionId !== signDefinitionIdForClass(entry.classId ?? '')) {
      errors.push(`classes[${index}].signDefinitionId is not deterministic for classId`);
    }
    if (entry.recognitionClassId !== recognitionClassIdForClass(entry.classId ?? '')) {
      errors.push(`classes[${index}].recognitionClassId is not deterministic for classId`);
    }
    if (!entry.gloss?.trim()) errors.push(`classes[${index}].gloss is required`);
    if (!entry.reviewedBy?.trim()) errors.push(`classes[${index}].reviewedBy is required`);

    const isBaseline = baselineSet.has(entry.classId ?? '');
    if (entry.isBaseline !== isBaseline) {
      errors.push(`classes[${index}].isBaseline does not match the baseline class list`);
    }
    if (entry.reviewStatus !== 'approved') {
      errors.push(`classes[${index}] must have reviewStatus="approved"`);
    }
    if (!isBaseline && !entry.description?.trim()) {
      errors.push(`Expanded class ${entry.classId} requires a reviewed gesture description`);
    }

    const uniqueFields: Array<keyof typeof seen> = [
      'classId',
      'dictionaryConceptId',
      'signDefinitionId',
      'recognitionClassId',
      'outputIndex',
    ];
    for (const key of uniqueFields) {
      const valueToTrack = entry[key];
      if (seen[key].has(valueToTrack as never)) {
        errors.push(`Duplicate ${key} in identity class manifest: ${String(valueToTrack)}`);
      }
      seen[key].add(valueToTrack as never);
    }
  });

  return errors;
}

// ---------------------------------------------------------------------------
// Deterministic participant-independent splitting
// ---------------------------------------------------------------------------

function ratioToBasisPoints(ratio: number): number {
  if (!Number.isFinite(ratio)) return -1;
  return Math.floor(ratio * 10000 + 0.5);
}

function participantRank(seed: number, participantId: string): string {
  return sha256Hex(`${seed}:${participantId}`);
}

export function computeParticipantSplit(
  participantIds: readonly string[],
  policy: UzslSplitPolicy = DEFAULT_SPLIT_POLICY,
  priorAssignments: Readonly<Record<string, UzslDatasetSplitName>> = {}
): UzslParticipantSplitResult {
  const errors: string[] = [];
  const emptyResult: UzslParticipantSplitResult = {
    ok: false,
    errors,
    ratiosBasisPoints: { train: 0, validation: 0, test: 0 },
    counts: { train: 0, validation: 0, test: 0 },
    participantsBySplit: { train: [], validation: [], test: [] },
    assignments: {},
  };

  if (policy.strategy !== 'participant_separated' || (policy.allowParticipantLeakage as unknown) !== false) {
    errors.push('Split policy must be participant_separated with allowParticipantLeakage=false');
  }
  if (!Number.isInteger(policy.seed)) errors.push('Split seed must be an integer');

  const trainBp = ratioToBasisPoints(policy.trainRatio);
  const validationBp = ratioToBasisPoints(policy.validationRatio);
  const testBp = ratioToBasisPoints(policy.testRatio);
  if (trainBp < 0 || validationBp < 0 || testBp < 0) {
    errors.push('Split ratios must be finite numbers');
  } else {
    if (validationBp <= 0 || testBp <= 0 || trainBp <= 0) {
      errors.push('trainRatio, validationRatio, and testRatio must each be > 0');
    }
    if (trainBp + validationBp + testBp !== 10000) {
      errors.push(
        `Split ratios must sum exactly to 1.0 in basis points (got ${trainBp + validationBp + testBp})`
      );
    }
  }

  const uniqueParticipants = [...new Set(participantIds)];
  for (const participant of uniqueParticipants) {
    if (!PSEUDONYM_RE.test(participant)) {
      errors.push(`Participant pseudonym "${participant}" must match ${PSEUDONYM_RE}`);
    }
  }
  if (uniqueParticipants.length < 3) {
    errors.push(
      `Need at least 3 distinct participants for a participant-separated train/validation/test split (found ${uniqueParticipants.length})`
    );
  }

  if (errors.length > 0) return emptyResult;

  const ranked = [...uniqueParticipants].sort((a, b) => {
    const rankA = participantRank(policy.seed, a);
    const rankB = participantRank(policy.seed, b);
    if (rankA !== rankB) return rankA < rankB ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });

  const n = ranked.length;
  const validationCount = Math.max(1, Math.floor((n * validationBp) / 10000));
  const testCount = Math.max(1, Math.floor((n * testBp) / 10000));
  const trainCount = n - validationCount - testCount;
  if (trainCount < 1) {
    errors.push(
      `Dataset cannot support a valid 3-way split: ${n} participant(s) leave ${trainCount} for training`
    );
    return emptyResult;
  }

  const names = ['train', 'validation', 'test'] as const;
  if (!priorAssignments || typeof priorAssignments !== 'object' || Array.isArray(priorAssignments) ||
      Object.entries(priorAssignments).some(([p, name]) => !PSEUDONYM_RE.test(p) || !names.includes(name))) {
    errors.push('Invalid prior participant assignments');
    return emptyResult;
  }
  const prior = new Map(Object.entries(priorAssignments));
  let train: string[], validation: string[], test: string[];
  if (!ranked.some(p => prior.has(p))) {
    train = ranked.slice(0, trainCount);
    validation = ranked.slice(trainCount, trainCount + validationCount);
    test = ranked.slice(trainCount + validationCount);
  } else {
    // Mirror the offline intake. Previous groups take priority over rounding.
    train = ranked.filter(p => prior.get(p) === 'train');
    validation = ranked.filter(p => prior.get(p) === 'validation');
    test = ranked.filter(p => prior.get(p) === 'test');
    const groups = { train, validation, test };
    const target = { train: trainCount, validation: validationCount, test: testCount };
    const deficit = (k: UzslDatasetSplitName) => target[k] - groups[k].length;
    const newcomers = ranked.filter(p => !prior.has(p));
    const vacant = names.filter(name => !groups[name].length);
    if (newcomers.length < vacant.length) {
      errors.push('Split history requires additional participants to fill empty groups');
      return emptyResult;
    }
    for (const person of newcomers) {
      const group = vacant.shift() ?? names.reduce((a, b) => deficit(b) > deficit(a) ? b : a);
      groups[group].push(person);
    }
  }
  if (test.length === 0 || validation.length === 0 || train.length === 0) {
    errors.push('Dataset cannot support a valid 3-way participant split with non-empty groups');
    return emptyResult;
  }

  const participantsBySplit = {
    train: [...train].sort(),
    validation: [...validation].sort(),
    test: [...test].sort(),
  };
  const assignments: Record<string, UzslDatasetSplitName> = {};
  for (const p of train) assignments[p] = 'train';
  for (const p of validation) assignments[p] = 'validation';
  for (const p of test) assignments[p] = 'test';

  // Defensive leakage verification.
  const seen = new Map<string, UzslDatasetSplitName>();
  for (const [split, people] of Object.entries(participantsBySplit) as Array<
    [UzslDatasetSplitName, string[]]
  >) {
    for (const person of people) {
      const previous = seen.get(person);
      if (previous && previous !== split) {
        errors.push(`Participant leakage detected for ${person}: ${previous} and ${split}`);
      }
      seen.set(person, split);
    }
  }
  if (errors.length > 0) return emptyResult;

  return {
    ok: true,
    errors: [],
    ratiosBasisPoints: { train: trainBp, validation: validationBp, test: testBp },
    counts: { train: train.length, validation: validation.length, test: test.length },
    participantsBySplit,
    assignments,
  };
}

// ---------------------------------------------------------------------------
// Canonical content hashing helpers (cross-language stable)
// ---------------------------------------------------------------------------

function quantize(value: number): number {
  return Math.floor(value * LANDMARK_QUANTIZATION + 0.5);
}

function frameIsStructurallyValid(frame: unknown): frame is UzslLandmarkFrame {
  if (!frame || typeof frame !== 'object') return false;
  const f = frame as Partial<UzslLandmarkFrame>;
  if (typeof f.timestampMs !== 'number' || !Number.isFinite(f.timestampMs)) return false;
  if (!Number.isInteger(f.handCount) || (f.handCount ?? -1) < 0 || (f.handCount ?? 3) > 2) return false;
  if (!Array.isArray(f.landmarks) || f.landmarks.length !== RAW_LANDMARK_VECTOR_SIZE) return false;
  return f.landmarks.every((v) => typeof v === 'number' && Number.isFinite(v));
}

export function canonicalizeFramesForHash(
  frames: readonly UzslLandmarkFrame[]
): Array<[number, number, number[]]> {
  return frames.map((frame) => [
    Math.floor(frame.timestampMs + 0.5),
    frame.handCount,
    frame.landmarks.map((v) => quantize(v)),
  ]);
}

export function computeSampleContentHash(
  classId: string,
  frames: readonly UzslLandmarkFrame[]
): string {
  return hashCanonicalObject({
    classId,
    frames: canonicalizeFramesForHash(frames),
  });
}

export function computeDatasetContentHash(dataset: UzslLandmarkDataset): string {
  return hashCanonicalObject({
    schema: dataset.schema,
    schemaVersion: dataset.schemaVersion,
    vectorSize: dataset.vectorSize,
    utterances: (dataset.utterances ?? []).map((u) => ({
      id: u.id,
      participantId: u.participantId,
      sessionId: u.sessionId,
      segments: (u.segments ?? []).map((s) => [s.kind, s.gloss, s.startFrame, s.endFrame]),
      frames: (u.frames ?? []).map((frame) => [
        typeof frame?.timestampMs === 'number' && Number.isFinite(frame.timestampMs)
          ? Math.floor(frame.timestampMs + 0.5)
          : 0,
        Number.isInteger(frame?.handCount) ? frame.handCount : 0,
        Array.isArray(frame?.landmarks)
          ? frame.landmarks.map((v) => (typeof v === 'number' && Number.isFinite(v) ? quantize(v) : 0))
          : [],
      ]),
    })),
  });
}

// ---------------------------------------------------------------------------
// Authorization, quality, duplicate, split and manifest building
// ---------------------------------------------------------------------------

function resolveSource(
  utteranceSource: string,
  utteranceSourceId: string | undefined,
  sources: readonly UzslSourceProvenanceRecord[]
): UzslSourceProvenanceRecord | undefined {
  if (utteranceSourceId) return sources.find((s) => s.sourceId === utteranceSourceId);
  return sources.find((s) => s.verificationRef === utteranceSource);
}

function resolvePermission(
  sourceId: string,
  permissionId: string | undefined,
  permissions: readonly UzslPermissionRecord[]
): { permission?: UzslPermissionRecord; errors: string[] } {
  const errors: string[] = [];
  if (permissionId) {
    const permission = permissions.find((p) => p.permissionId === permissionId);
    if (!permission) {
      errors.push(`permissionId "${permissionId}" has no authorization record`);
      return { errors };
    }
    errors.push(...validatePermissionRecord(permission, sourceId));
    return { permission, errors };
  }
  const forSource = permissions.filter((p) => p.sourceId === sourceId);
  if (forSource.length === 0) {
    errors.push(`No permission record exists for source "${sourceId}"`);
    return { errors };
  }
  for (const permission of forSource) {
    errors.push(...validatePermissionRecord(permission, sourceId));
  }
  const active = forSource.find(
    (p) => p.status === 'active' && p.verified === true && p.mlTrainingPermitted === true
  );
  return { permission: active, errors };
}

function validatePermissionRecord(permission: UzslPermissionRecord, sourceId: string): string[] {
  const errors: string[] = [];
  if (permission.sourceId !== sourceId) {
    errors.push(`Permission "${permission.permissionId}" does not belong to source "${sourceId}"`);
  }
  if (permission.status === 'revoked' || permission.revokedAt) {
    errors.push(`Permission "${permission.permissionId}" is revoked`);
  } else if (permission.status !== 'active') {
    errors.push(`Permission "${permission.permissionId}" is not active (status=${permission.status})`);
  }
  if (permission.verified !== true) {
    errors.push(`Permission "${permission.permissionId}" is unverified`);
  }
  if (permission.mlTrainingPermitted !== true) {
    errors.push(`Permission "${permission.permissionId}" does not permit ML training`);
  }
  if (permission.basis === 'verified_license') {
    if (permission.licenseVerified !== true) {
      errors.push(`Permission "${permission.permissionId}" relies on an unverified license`);
    }
    if (!permission.licenseId?.trim()) {
      errors.push(`Permission "${permission.permissionId}" requires a licenseId`);
    }
  } else if (permission.basis === 'explicit_permission') {
    if (!permission.permissionId?.trim()) {
      errors.push('Explicit permission requires a permissionId');
    }
  } else {
    errors.push(`Permission "${permission.permissionId}" has an unsupported basis`);
  }
  return errors;
}

function resolveConsent(
  participantPseudonym: string,
  consentRecordId: string | undefined,
  consents: readonly UzslConsentRecord[]
): { consent?: UzslConsentRecord; errors: string[] } {
  const errors: string[] = [];
  const matching = consentRecordId
    ? consents.filter((c) => c.consentRecordId === consentRecordId)
    : consents.filter((c) => c.participantPseudonym === participantPseudonym);

  if (matching.length === 0) {
    errors.push(`No consent record exists for participant "${participantPseudonym}"`);
    return { errors };
  }
  for (const consent of matching) {
    if (consent.participantPseudonym !== participantPseudonym) {
      errors.push(
        `Consent record "${consent.consentRecordId}" belongs to a different participant pseudonym`
      );
    }
    if (consent.status === 'revoked' || consent.revokedAt) {
      errors.push(`Consent for participant "${participantPseudonym}" is revoked`);
    } else if (consent.status !== 'granted') {
      errors.push(
        `Consent for participant "${participantPseudonym}" is not granted (status=${consent.status})`
      );
    }
    if (consent.verified !== true) {
      errors.push(`Consent for participant "${participantPseudonym}" is unverified`);
    }
    if (consent.scope !== 'landmark_training') {
      errors.push(`Consent for participant "${participantPseudonym}" has unsupported scope`);
    }
  }
  const granted = matching.find(
    (c) => c.status === 'granted' && c.verified === true && c.scope === 'landmark_training' && !c.revokedAt
  );
  return { consent: granted, errors };
}

function emptyReport(synthetic: boolean): UzslDatasetQualityReport {
  return {
    valid: false,
    trainingEligible: false,
    synthetic,
    errors: [],
    schemaErrors: [],
    finiteNumberErrors: [],
    frameChannelErrors: [],
    handVisibilityErrors: [],
    minimumUsableFrameErrors: [],
    identityErrors: [],
    authorizationErrors: [],
    duplicateErrors: [],
    splitErrors: [],
    usableSampleCount: 0,
    participantCount: 0,
    sampleRecords: [],
    duplicateGroups: [],
  };
}

export function buildDatasetIntegrity(
  input: UzslDatasetIntegrityInput,
  priorAssignments: Readonly<Record<string, UzslDatasetSplitName>> = {}
): UzslDatasetIntegrityBuildResult {
  const report = emptyReport(Boolean(input?.synthetic));
  const errors = report.errors;

  if (!input || typeof input !== 'object') {
    report.errors.push('Dataset integrity input must be an object');
    return { ok: false, errors: report.errors, report };
  }
  if (input.schema !== 'signal.uzsl.dataset-integrity-input' || input.schemaVersion !== 1) {
    report.schemaErrors.push('Unsupported dataset integrity input schema/version');
  }
  if (!input.datasetId?.trim() || !input.datasetVersion?.trim()) {
    report.schemaErrors.push('datasetId and datasetVersion are required');
  }

  const classManifestErrors = validateIdentityClassManifest(input.classManifest);
  report.identityErrors.push(...classManifestErrors);
  const classById = new Map<string, UzslIdentityClassEntry>();
  if (input.classManifest && Array.isArray(input.classManifest.classes)) {
    for (const entry of input.classManifest.classes) {
      if (entry && typeof entry === 'object' && typeof entry.classId === 'string') {
        classById.set(entry.classId, entry);
      }
    }
  }

  const dataset = input.dataset;
  if (!dataset || typeof dataset !== 'object') {
    report.schemaErrors.push('dataset must be an object');
  } else {
    if (dataset.schema !== 'signal.uzsl.landmarks' || dataset.schemaVersion !== 1) {
      report.schemaErrors.push('Unsupported landmark dataset schema/version');
    }
    if (dataset.vectorSize !== RAW_LANDMARK_VECTOR_SIZE) {
      report.frameChannelErrors.push('Dataset vectorSize must be 1662');
    }
    if (!Array.isArray(dataset.utterances) || dataset.utterances.length === 0) {
      report.schemaErrors.push('Dataset must contain at least one utterance');
    }
  }

  const authorization: UzslDatasetAuthorizationRecords = input.authorization ?? {
    sources: [],
    permissions: [],
    consents: [],
  };
  const sources = Array.isArray(authorization.sources) ? authorization.sources : [];
  const permissions = Array.isArray(authorization.permissions) ? authorization.permissions : [];
  const consents = Array.isArray(authorization.consents) ? authorization.consents : [];
  if (!Array.isArray(authorization.sources) || !Array.isArray(authorization.permissions) || !Array.isArray(authorization.consents)) {
    report.authorizationErrors.push('authorization must provide sources, permissions, and consents arrays');
  }
  if (input.synthetic) {
    const nonSyntheticSources = sources.filter((s) => s.synthetic !== true);
    if (nonSyntheticSources.length > 0) {
      report.authorizationErrors.push('Synthetic dataset input must use synthetic_fixture sources only');
    }
  } else {
    const syntheticSources = sources.filter((s) => s.synthetic === true || s.sourceType === 'synthetic_fixture');
    if (syntheticSources.length > 0) {
      report.authorizationErrors.push('Synthetic sources cannot be used in a non-synthetic dataset');
    }
  }

  const preprocessing: UzslPreprocessingConfig = input.preprocessing ?? DEFAULT_PREPROCESSING;
  if (
    preprocessing.rawVectorSize !== 1662 ||
    preprocessing.sequenceFrames !== 32 ||
    preprocessing.featureChannels !== 708
  ) {
    report.frameChannelErrors.push('Preprocessing configuration must be 1662 raw -> 32x708');
  }

  const splitPolicy: UzslSplitPolicy = input.splitPolicy ?? DEFAULT_SPLIT_POLICY;
  const sampleRecords: UzslSampleIntegrityRecord[] = [];
  const usedSources = new Map<string, UzslManifestSourceReference>();
  const usedConsents = new Map<string, UzslManifestConsentReference>();
  const participants = new Set<string>();

  const utterances = dataset && Array.isArray(dataset.utterances) ? dataset.utterances : [];
  const seenUtteranceIds = new Set<string>();
  const seenSampleIds = new Set<string>();

  utterances.forEach((utterance, utteranceIndex) => {
    const prefix = `utterances[${utteranceIndex}]`;
    if (!utterance || typeof utterance !== 'object') {
      report.schemaErrors.push(`${prefix} must be an object`);
      return;
    }
    if (!utterance.id?.trim()) report.schemaErrors.push(`${prefix}.id is required`);
    else if (seenUtteranceIds.has(utterance.id)) {
      report.schemaErrors.push(`${prefix}.id duplicates an earlier utterance id: ${utterance.id}`);
    } else {
      seenUtteranceIds.add(utterance.id);
    }
    const participant = typeof utterance.participantId === 'string' ? utterance.participantId : '';
    if (!participant.trim()) {
      report.schemaErrors.push(`${prefix}.participantId is required`);
    } else if (!PSEUDONYM_RE.test(participant)) {
      report.schemaErrors.push(`${prefix}.participantId must be an ASCII pseudonymous identifier`);
    } else {
      participants.add(participant);
    }
    if (utterance.nominalSampleRateHz !== 10) report.schemaErrors.push(`${prefix} must declare 10 FPS`);
    if (!utterance.sessionId?.trim()) report.schemaErrors.push(`${prefix}.sessionId is required`);
    if (utterance.language !== 'uzsl') report.schemaErrors.push(`${prefix}.language must be uzsl`);
    if (utterance.purpose !== undefined && utterance.purpose !== 'collection') {
      report.authorizationErrors.push(`${prefix} recording purpose does not allow training`);
    }
    if (utterance.consentConfirmed !== true) {
      report.authorizationErrors.push(`${prefix}.consentConfirmed must be true`);
    }
    if (utterance.boundaryMethod !== 'human-marked') {
      report.schemaErrors.push(`${prefix}.boundaryMethod must be human-marked`);
    }

    // Authorization checks (per utterance, before sample extraction).
    const utteranceRecord = utterance as unknown as { sourceId?: string; permissionId?: string; consentRecordId?: string };
    const source = resolveSource(utterance.source ?? '', utteranceRecord.sourceId, sources);
    let resolvedSourceId = '';
    if (!source) {
      report.authorizationErrors.push(
        `${prefix} has no verified source provenance record for "${utterance.source ?? ''}"`
      );
    } else {
      resolvedSourceId = source.sourceId;
      if (source.verified !== true) {
        report.authorizationErrors.push(`${prefix} source "${source.sourceId}" is unverified`);
      }
      if (source.synthetic === true && !input.synthetic) {
        report.authorizationErrors.push(`${prefix} uses synthetic source in a non-synthetic dataset`);
      }
    }
    const permissionResult = resolvedSourceId
      ? resolvePermission(resolvedSourceId, utteranceRecord.permissionId, permissions)
      : { permission: undefined, errors: [] as string[] };
    report.authorizationErrors.push(...permissionResult.errors.map((e) => `${prefix}: ${e}`));
    const consentResult = participant
      ? resolveConsent(participant, utteranceRecord.consentRecordId, consents)
      : { consent: undefined, errors: [] as string[] };
    report.authorizationErrors.push(...consentResult.errors.map((e) => `${prefix}: ${e}`));

    if (resolvedSourceId && permissionResult.permission && source?.verified === true && consentResult.consent) {
      const permission = permissionResult.permission;
      const consent = consentResult.consent;
      if (!usedSources.has(resolvedSourceId)) {
        usedSources.set(resolvedSourceId, {
          sourceId: resolvedSourceId,
          sourceType: source.sourceType,
          verified: true,
          permissionId: permission.permissionId,
          authorizationBasis: permission.basis,
          permissionStatus: 'active',
          licenseId: permission.licenseId?.trim() ? permission.licenseId : null,
          licenseVerified: permission.basis === 'verified_license' ? permission.licenseVerified === true : false,
        });
      }
      if (!usedConsents.has(consent.consentRecordId)) {
        usedConsents.set(consent.consentRecordId, {
          consentRecordId: consent.consentRecordId,
          participantPseudonym: consent.participantPseudonym,
          status: 'granted',
          verified: true,
        });
      }
    }

    // Frames.
    const frames = Array.isArray(utterance.frames) ? utterance.frames : [];
    if (frames.length < 2) {
      report.schemaErrors.push(`${prefix} must contain at least two frames`);
      return;
    }
    if (frames.length > 300) report.schemaErrors.push(`${prefix} exceeds 300 frames`);
    let lastTimestamp = -Infinity;
    let allFramesStructurallyValid = true;
    frames.forEach((frame, frameIndex) => {
      const fPrefix = `${prefix}.frames[${frameIndex}]`;
      if (!frame || typeof frame !== 'object') {
        report.schemaErrors.push(`${fPrefix} must be an object`);
        allFramesStructurallyValid = false;
        return;
      }
      const timestamp = (frame as UzslLandmarkFrame).timestampMs;
      if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
        report.finiteNumberErrors.push(`${fPrefix}.timestampMs must be finite`);
        allFramesStructurallyValid = false;
      } else {
        if (timestamp < 0) report.schemaErrors.push(`${fPrefix}.timestampMs must be non-negative`);
        if (timestamp <= lastTimestamp) {
          report.schemaErrors.push(`${fPrefix}.timestampMs must be strictly increasing`);
        }
        if (timestamp - lastTimestamp < 100) report.schemaErrors.push(`${fPrefix} exceeds 10 FPS`);
        lastTimestamp = timestamp;
      }
      const handCount = (frame as UzslLandmarkFrame).handCount;
      if (!Number.isInteger(handCount) || handCount < 0 || handCount > 2) {
        report.frameChannelErrors.push(`${fPrefix}.handCount must be an integer from 0 to 2`);
        allFramesStructurallyValid = false;
      }
      const landmarks = (frame as UzslLandmarkFrame).landmarks;
      if (!Array.isArray(landmarks) || landmarks.length !== RAW_LANDMARK_VECTOR_SIZE) {
        report.frameChannelErrors.push(
          `${fPrefix}.landmarks must contain ${RAW_LANDMARK_VECTOR_SIZE} values`
        );
        allFramesStructurallyValid = false;
      } else if (!landmarks.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 3.4e38)) {
        report.finiteNumberErrors.push(`${fPrefix}.landmarks must contain finite numbers only`);
        allFramesStructurallyValid = false;
      } else if (handSlotCount(landmarks) !== handCount) {
        report.frameChannelErrors.push(`${fPrefix} handCount conflicts with hand landmarks`);
        allFramesStructurallyValid = false;
      }
    });

    // Segments.
    const segments = Array.isArray(utterance.segments) ? utterance.segments : [];
    if (segments.length === 0) {
      report.schemaErrors.push(`${prefix} must contain at least one annotated segment`);
      return;
    }
    let nextStart = 0;
    segments.forEach((segment, segmentIndex) => {
      const sPrefix = `${prefix}.segments[${segmentIndex}]`;
      if (!segment || typeof segment !== 'object') {
        report.schemaErrors.push(`${sPrefix} must be an object`);
        return;
      }
      if (!['sign', 'transition', 'non-sign'].includes(segment.kind)) {
        report.schemaErrors.push(`${sPrefix}.kind must be sign, transition, or non-sign`);
      }
      if (segment.kind === 'sign' && !segment.gloss?.trim()) {
        report.schemaErrors.push(`${sPrefix}.gloss is required for signs`);
      }
      if (segment.kind !== 'sign' && segment.gloss?.trim()) {
        report.schemaErrors.push(`${sPrefix}.gloss must be empty for non-sign segments`);
      }
      if (
        !Number.isInteger(segment.startFrame) ||
        segment.startFrame !== nextStart ||
        !Number.isInteger(segment.endFrame) ||
        segment.endFrame <= segment.startFrame ||
        segment.endFrame > frames.length
      ) {
        report.schemaErrors.push(`${sPrefix} must form a valid contiguous frame range`);
        return;
      }
      nextStart = segment.endFrame;

      if (segment.kind !== 'sign') return;

      const classEntry = classById.get(segment.gloss);
      if (!classEntry) {
        report.identityErrors.push(
          `${sPrefix}.gloss "${segment.gloss}" is absent from the identity class manifest`
        );
      }

      const segmentFrames = frames.slice(segment.startFrame, segment.endFrame);
      const handVisibleFrames = segmentFrames.filter(
        (frame) => frame && Number.isInteger(frame.handCount) && frame.handCount > 0
      ).length;
      const usableFrames = segmentFrames.filter((frame) => frameIsStructurallyValid(frame)).length;
      const usableWithHands = segmentFrames.filter(
        (frame) => frameIsStructurallyValid(frame) && frame.handCount > 0
      ).length;

      if (!hasSampledFaceReference(segmentFrames)) {
        report.minimumUsableFrameErrors.push(`${sPrefix} missing face landmark 17 reference`);
      }
      if (segmentFrames.length < MIN_SIGN_FRAMES) {
        report.minimumUsableFrameErrors.push(
          `${sPrefix} sign needs at least ${MIN_SIGN_FRAMES} frames (got ${segmentFrames.length})`
        );
      }
      if (usableWithHands < MIN_SIGN_FRAMES) {
        report.minimumUsableFrameErrors.push(
          `${sPrefix} sign needs at least ${MIN_SIGN_FRAMES} usable frames with hands visible (got ${usableWithHands})`
        );
      }
      if (segmentFrames.length > 0 && handVisibleFrames / segmentFrames.length < MIN_HAND_VISIBILITY_RATIO) {
        report.handVisibilityErrors.push(
          `${sPrefix} hands must be visible in at least 75% of sign frames (got ${handVisibleFrames}/${segmentFrames.length})`
        );
      }

      const classId = segment.gloss;
      const sampleId = sampleIdFor(input.datasetId ?? '', utterance.id ?? '', segmentIndex, classId);
      if (seenSampleIds.has(sampleId)) {
        report.identityErrors.push(`Duplicate deterministic sampleId: ${sampleId}`);
      }
      seenSampleIds.add(sampleId);

      const contentHash =
        allFramesStructurallyValid && usableFrames === segmentFrames.length
          ? computeSampleContentHash(classId, segmentFrames)
          : '';

      sampleRecords.push({
        sampleId,
        utteranceId: utterance.id ?? '',
        sessionId: utterance.sessionId ?? '',
        segmentIndex,
        participantPseudonym: participant,
        classId,
        signDefinitionId: classEntry?.signDefinitionId ?? '',
        recognitionClassId: classEntry?.recognitionClassId ?? '',
        outputIndex: classEntry?.outputIndex ?? -1,
        frameCount: segmentFrames.length,
        handVisibleFrameCount: handVisibleFrames,
        usableFrameCount: usableFrames,
        contentHash,
        split: null,
        sourceId: resolvedSourceId,
        permissionId: permissionResult.permission?.permissionId ?? '',
        consentRecordId: consentResult.consent?.consentRecordId ?? '',
      });
    });
    if (nextStart !== frames.length) {
      report.schemaErrors.push(`${prefix} segments must cover every frame`);
    }
  });

  // Duplicate detection via canonical content hashes.
  const byHash = new Map<string, UzslSampleIntegrityRecord[]>();
  for (const record of sampleRecords) {
    if (!record.contentHash) continue;
    const list = byHash.get(record.contentHash) ?? [];
    list.push(record);
    byHash.set(record.contentHash, list);
  }
  const duplicateGroups: UzslDuplicateSampleGroup[] = [];
  for (const hash of [...byHash.keys()].sort()) {
    const group = byHash.get(hash)!;
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => (a.sampleId < b.sampleId ? -1 : a.sampleId > b.sampleId ? 1 : 0));
    duplicateGroups.push({
      contentHash: hash,
      sampleIds: sorted.map((r) => r.sampleId),
      utteranceIds: [...new Set(sorted.map((r) => r.utteranceId))].sort(),
      occurrences: sorted.map((r) => ({
        sampleId: r.sampleId,
        utteranceId: r.utteranceId,
        segmentIndex: r.segmentIndex,
        participantPseudonym: r.participantPseudonym,
      })),
    });
    report.duplicateErrors.push(
      `Duplicate sample content hash ${hash.slice(0, 12)} appears ${group.length} times: ${sorted
        .map((r) => r.sampleId)
        .join(', ')}`
    );
  }
  report.duplicateGroups = duplicateGroups;

  // Deterministic participant-independent split.
  const participantList = [...participants].sort();
  report.participantCount = participantList.length;
  const splitResult = computeParticipantSplit(participantList, splitPolicy, priorAssignments);
  if (!splitResult.ok) {
    report.splitErrors.push(...splitResult.errors);
  } else {
    for (const record of sampleRecords) {
      const split = splitResult.assignments[record.participantPseudonym];
      if (!split) {
        report.splitErrors.push(
          `Sample ${record.sampleId} participant "${record.participantPseudonym}" has no split assignment`
        );
      } else {
        record.split = split;
      }
    }
    // Defensive: no participant in more than one split.
    const splitByParticipant = new Map<string, UzslDatasetSplitName>();
    for (const record of sampleRecords) {
      if (!record.split) continue;
      const previous = splitByParticipant.get(record.participantPseudonym);
      if (previous && previous !== record.split) {
        report.splitErrors.push(
          `Participant leakage: "${record.participantPseudonym}" appears in ${previous} and ${record.split}`
        );
      }
      splitByParticipant.set(record.participantPseudonym, record.split);
    }
  }

  if (sampleRecords.length === 0) {
    report.schemaErrors.push('Dataset contains no labelled sign segments');
  }

  report.sampleRecords = sampleRecords;
  report.usableSampleCount = sampleRecords.length;
  report.errors = [
    ...report.schemaErrors,
    ...report.finiteNumberErrors,
    ...report.frameChannelErrors,
    ...report.handVisibilityErrors,
    ...report.minimumUsableFrameErrors,
    ...report.identityErrors,
    ...report.authorizationErrors,
    ...report.duplicateErrors,
    ...report.splitErrors,
  ];
  report.valid = report.errors.length === 0;
  report.trainingEligible = report.valid && !report.synthetic && sampleRecords.length > 0;

  if (!report.valid || !splitResult.ok) {
    return { ok: false, errors: report.errors, report };
  }

  // -----------------------------------------------------------------------
  // Reproducible manifest
  // -----------------------------------------------------------------------
  const sortedRecords = [...sampleRecords].sort((a, b) =>
    a.sampleId < b.sampleId ? -1 : a.sampleId > b.sampleId ? 1 : 0
  );
  const samples: UzslManifestSampleEntry[] = sortedRecords.map((record) => ({
    sampleId: record.sampleId,
    utteranceId: record.utteranceId,
    sessionId: record.sessionId,
    participantPseudonym: record.participantPseudonym,
    classId: record.classId,
    signDefinitionId: record.signDefinitionId,
    recognitionClassId: record.recognitionClassId,
    outputIndex: record.outputIndex,
    frameCount: record.frameCount,
    split: record.split as UzslDatasetSplitName,
    sourceId: record.sourceId,
    permissionId: record.permissionId,
    consentRecordId: record.consentRecordId ?? '',
  }));
  const classDistribution: Record<string, number> = {};
  for (const record of sortedRecords) {
    classDistribution[record.classId] = (classDistribution[record.classId] ?? 0) + 1;
  }
  const orderedClassDistribution: Record<string, number> = {};
  for (const key of Object.keys(classDistribution).sort()) {
    orderedClassDistribution[key] = classDistribution[key];
  }
  const splitAssignments: Record<string, UzslDatasetSplitName> = {};
  for (const record of sortedRecords) {
    splitAssignments[record.sampleId] = record.split as UzslDatasetSplitName;
  }
  const participantSplitAssignments: Record<string, UzslDatasetSplitName> = {};
  for (const participant of participantList) {
    const split = splitResult.assignments[participant];
    if (split) participantSplitAssignments[participant] = split;
  }
  const sampleCountsBySplit = { train: 0, validation: 0, test: 0 };
  for (const record of sortedRecords) {
    if (record.split) sampleCountsBySplit[record.split] += 1;
  }
  const sampleContentSha256: Record<string, string> = {};
  for (const record of sortedRecords) {
    sampleContentSha256[record.sampleId] = record.contentHash;
  }
  const sortedSources = [...usedSources.values()].sort((a, b) =>
    a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0
  );
  const sortedConsents = [...usedConsents.values()].sort((a, b) =>
    a.consentRecordId < b.consentRecordId ? -1 : a.consentRecordId > b.consentRecordId ? 1 : 0
  );

  const manifestBody: Omit<UzslDatasetIntegrityManifest, 'manifestSha256'> = {
    schema: 'signal.uzsl.dataset-integrity-manifest',
    schemaVersion: 1,
    datasetId: input.datasetId,
    datasetVersion: input.datasetVersion,
    synthetic: Boolean(input.synthetic),
    trainingEligible: report.trainingEligible,
    classManifest: input.classManifest,
    samples,
    authorizedSampleIds: samples.map((s) => s.sampleId),
    sampleCount: samples.length,
    participantCount: participantList.length,
    classDistribution: orderedClassDistribution,
    sources: sortedSources,
    consents: sortedConsents,
    splitAssignments,
    participantSplitAssignments,
    splits: {
      strategy: 'participant_separated',
      seed: splitPolicy.seed,
      ratiosBasisPoints: splitResult.ratiosBasisPoints,
      counts: splitResult.counts,
      participantsBySplit: splitResult.participantsBySplit,
      sampleCountsBySplit,
    },
    preprocessing,
    contentHashes: {
      datasetSha256: computeDatasetContentHash(dataset),
      classManifestSha256: hashCanonicalObject(input.classManifest),
      sampleContentSha256,
      samplesSha256: hashCanonicalObject(
        sortedRecords.map((record) => [record.sampleId, record.contentHash])
      ),
    },
  };
  const manifest: UzslDatasetIntegrityManifest = {
    ...manifestBody,
    manifestSha256: hashCanonicalObject(manifestBody),
  };

  return { ok: true, errors: [], report, manifest };
}

export function verifyDatasetIntegrityManifest(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['Dataset integrity manifest must be an object'];
  const manifest = value as Partial<UzslDatasetIntegrityManifest>;
  if (manifest.schema !== 'signal.uzsl.dataset-integrity-manifest' || manifest.schemaVersion !== 1) {
    errors.push('Unsupported dataset integrity manifest schema/version');
  }
  if (!manifest.datasetId?.trim() || !manifest.datasetVersion?.trim()) {
    errors.push('datasetId and datasetVersion are required');
  }
  if (typeof manifest.synthetic !== 'boolean') errors.push('synthetic must be a boolean');
  if (typeof manifest.trainingEligible !== 'boolean') errors.push('trainingEligible must be a boolean');
  if (manifest.synthetic === true && manifest.trainingEligible === true) {
    errors.push('Synthetic datasets are never training eligible');
  }
  if (!manifest.manifestSha256 || !SHA256_RE.test(manifest.manifestSha256)) {
    errors.push('manifestSha256 must be a 64-character hex digest');
  } else {
    const { manifestSha256: _ignored, ...body } = manifest as UzslDatasetIntegrityManifest;
    const recomputed = hashCanonicalObject(body);
    if (recomputed !== manifest.manifestSha256) {
      errors.push('manifestSha256 does not match the canonical manifest content');
    }
  }
  errors.push(...validateIdentityClassManifest(manifest.classManifest));

  if (!Array.isArray(manifest.samples)) {
    errors.push('samples must be an array');
    return errors;
  }
  if (!Array.isArray(manifest.authorizedSampleIds)) {
    errors.push('authorizedSampleIds must be an array');
  } else if (manifest.authorizedSampleIds.length !== manifest.samples.length) {
    errors.push('authorizedSampleIds length must equal samples length');
  }
  if (manifest.sampleCount !== manifest.samples.length) {
    errors.push('sampleCount must equal samples length');
  }
  if (!Number.isInteger(manifest.participantCount) || (manifest.participantCount ?? 0) < 3) {
    errors.push('participantCount must be an integer >= 3');
  }

  const classManifest = manifest.classManifest;
  const classById = new Map<string, UzslIdentityClassEntry>();
  if (classManifest && Array.isArray(classManifest.classes)) {
    for (const entry of classManifest.classes) classById.set(entry.classId, entry);
  }

  const seenSampleIds = new Set<string>();
  const splitByParticipant = new Map<string, UzslDatasetSplitName>();
  const validSplits = new Set(['train', 'validation', 'test']);
  const splitCounts = { train: 0, validation: 0, test: 0 };
  for (const [index, sample] of manifest.samples.entries()) {
    const prefix = `samples[${index}]`;
    if (!sample || typeof sample !== 'object') {
      errors.push(`${prefix} must be an object`);
      continue;
    }
    if (!SAMPLE_ID_RE.test(sample.sampleId ?? '')) errors.push(`${prefix}.sampleId is invalid`);
    if (seenSampleIds.has(sample.sampleId)) errors.push(`Duplicate sampleId: ${sample.sampleId}`);
    seenSampleIds.add(sample.sampleId);
    if (!PSEUDONYM_RE.test(sample.participantPseudonym ?? '')) {
      errors.push(`${prefix}.participantPseudonym is invalid`);
    }
    if (!validSplits.has(sample.split)) {
      errors.push(`${prefix}.split is invalid`);
    } else {
      splitCounts[sample.split] += 1;
      const previous = splitByParticipant.get(sample.participantPseudonym);
      if (previous && previous !== sample.split) {
        errors.push(
          `Participant leakage: "${sample.participantPseudonym}" appears in ${previous} and ${sample.split}`
        );
      }
      splitByParticipant.set(sample.participantPseudonym, sample.split);
    }
    const classEntry = classById.get(sample.classId);
    if (!classEntry) {
      errors.push(`${prefix}.classId "${sample.classId}" is absent from classManifest`);
    } else {
      if (sample.outputIndex !== classEntry.outputIndex) {
        errors.push(`${prefix}.outputIndex does not match classManifest`);
      }
      if (sample.signDefinitionId !== classEntry.signDefinitionId) {
        errors.push(`${prefix}.signDefinitionId does not match classManifest`);
      }
      if (sample.recognitionClassId !== classEntry.recognitionClassId) {
        errors.push(`${prefix}.recognitionClassId does not match classManifest`);
      }
    }
    if (!sample.sourceId?.trim() || !sample.permissionId?.trim() || !sample.consentRecordId?.trim()) {
      errors.push(`${prefix} requires sourceId, permissionId, and consentRecordId`);
    }
    if (manifest.splitAssignments && manifest.splitAssignments[sample.sampleId] !== sample.split) {
      errors.push(`${prefix}.split disagrees with splitAssignments`);
    }
  }
  if (!manifest.splitAssignments || typeof manifest.splitAssignments !== 'object' ||
      Array.isArray(manifest.splitAssignments) || Object.keys(manifest.splitAssignments).length !== seenSampleIds.size) {
    errors.push('splitAssignments must contain exactly the listed samples');
  }
  if (manifest.authorizedSampleIds && Array.isArray(manifest.authorizedSampleIds)) {
    const sortedIds = [...manifest.authorizedSampleIds].sort();
    if (new Set(sortedIds).size !== sortedIds.length) {
      errors.push('authorizedSampleIds contains duplicates');
    }
    for (const id of sortedIds) {
      if (!seenSampleIds.has(id)) errors.push(`authorizedSampleIds references unknown sample ${id}`);
    }
  }

  if (manifest.splits) {
    const { splits } = manifest;
    if (splits.strategy !== 'participant_separated') {
      errors.push('splits.strategy must be participant_separated');
    }
    if ('splitPlan' in manifest) {
      const plan = manifest.splitPlan;
      const previous = plan?.previousIntegritySha256;
      if (!plan || typeof plan !== 'object' || Object.keys(plan).length !== 3 ||
          !Number.isInteger(plan.seed) || plan.seed < 0 || plan.seed >= 2**32 || plan.seed !== splits.seed ||
          !manifest.participantSplitAssignments ||
          plan.assignmentsSha256 !== hashCanonicalObject(manifest.participantSplitAssignments) ||
          !Array.isArray(previous) || previous.some(v => typeof v !== 'string' || !SHA256_RE.test(v)) ||
          previous.length !== new Set(previous).size) {
        errors.push('Invalid splitPlan or mismatch with participant assignments');
      }
    }
    const bp = splits.ratiosBasisPoints;
    if (!bp || ![bp.train, bp.validation, bp.test].every(Number.isInteger) || bp.train + bp.validation + bp.test !== 10000 || bp.train <= 0 || bp.validation <= 0 || bp.test <= 0) {
      errors.push('splits.ratiosBasisPoints must be positive and sum to 10000');
    }
    if (
      splits.sampleCountsBySplit?.train !== splitCounts.train ||
      splits.sampleCountsBySplit?.validation !== splitCounts.validation ||
      splits.sampleCountsBySplit?.test !== splitCounts.test
    ) {
      errors.push('splits.sampleCountsBySplit does not match sample split assignments');
    }
    const listedParticipants = new Set<string>();
    for (const split of ['train', 'validation', 'test'] as const) {
      const people = splits.participantsBySplit?.[split] ?? [];
      if (!Array.isArray(people) || people.length === 0) {
        errors.push(`splits.participantsBySplit.${split} must be non-empty`);
        continue;
      }
      if (splits.counts?.[split] !== people.length) {
        errors.push(`splits.counts.${split} does not match participantsBySplit.${split}`);
      }
      for (const person of people) {
        if (typeof person !== 'string' || !PSEUDONYM_RE.test(person)) errors.push('Invalid pseudonym in participantsBySplit');
        if (manifest.participantSplitAssignments?.[person] !== split) {
          errors.push('participantSplitAssignments disagrees with participantsBySplit');
        }
        if (listedParticipants.has(person)) {
          errors.push(`Participant "${person}" is listed in more than one split`);
        }
        listedParticipants.add(person);
        const expected = splitByParticipant.get(person);
        if (expected && expected !== split) {
          errors.push(`Participant "${person}" is listed in ${split} but samples are in ${expected}`);
        }
      }
    }
    const assignments = manifest.participantSplitAssignments;
    if (manifest.participantCount !== listedParticipants.size || !assignments || typeof assignments !== 'object' ||
        Array.isArray(assignments) || Object.keys(assignments).length !== listedParticipants.size) {
      errors.push('participantSplitAssignments must contain exactly the listed participants');
    }
    for (const person of splitByParticipant.keys()) {
      if (!listedParticipants.has(person)) {
        errors.push(`Participant "${person}" is missing from splits.participantsBySplit`);
      }
    }
  } else {
    errors.push('splits is required');
  }

  const hashes = manifest.contentHashes;
  if (!hashes || typeof hashes !== 'object') {
    errors.push('contentHashes is required');
  } else {
    const fields = ['sampleXYSha256', 'sampleModelInputSha256'] as const;
    if (fields.some(key => key in hashes)) {
      for (const key of fields) {
        const index = hashes[key];
        if (!index || typeof index !== 'object' || Array.isArray(index) ||
            Object.keys(index).length !== seenSampleIds.size ||
            Object.entries(index).some(([id, d]) => !seenSampleIds.has(id) ||
              typeof d !== 'string' || !/^[a-f0-9]{64}$/.test(d)) ||
            new Set(Object.values(index)).size !== seenSampleIds.size) {
          errors.push(`contentHashes.${key} requires a unique digest for every sample`);
        }
      }
    }
    if (!hashes.datasetSha256 || !SHA256_RE.test(hashes.datasetSha256)) {
      errors.push('contentHashes.datasetSha256 must be a 64-character hex digest');
    }
    if (!hashes.classManifestSha256 || !SHA256_RE.test(hashes.classManifestSha256)) {
      errors.push('contentHashes.classManifestSha256 must be a 64-character hex digest');
    } else if (hashCanonicalObject(manifest.classManifest) !== hashes.classManifestSha256) {
      errors.push('contentHashes.classManifestSha256 does not match classManifest');
    }
    if (!hashes.sampleContentSha256 || typeof hashes.sampleContentSha256 !== 'object') {
      errors.push('contentHashes.sampleContentSha256 must be an object');
    } else {
      for (const sample of manifest.samples) {
        const contentHash = hashes.sampleContentSha256[sample.sampleId];
        if (!contentHash || !SHA256_RE.test(contentHash)) {
          errors.push(`Missing or invalid content hash for sample ${sample.sampleId}`);
        }
      }
      const entries = Object.entries(hashes.sampleContentSha256).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0
      );
      const recomputed = hashCanonicalObject(entries.map(([sampleId, contentHash]) => [sampleId, contentHash]));
      if (hashes.samplesSha256 !== recomputed) {
        errors.push('contentHashes.samplesSha256 does not match sampleContentSha256');
      }
    }
  }

  if (manifest.preprocessing) {
    const p = manifest.preprocessing;
    if (p.rawVectorSize !== 1662 || p.sequenceFrames !== 32 || p.featureChannels !== 708) {
      errors.push('preprocessing must preserve the 1662 -> 32x708 contract');
    }
  } else {
    errors.push('preprocessing is required');
  }

  if (manifest.trainingEligible === true) {
    if (!Array.isArray(manifest.sources) || manifest.sources.length === 0) {
      errors.push('trainingEligible manifest requires at least one verified source');
    }
    if (!Array.isArray(manifest.consents) || manifest.consents.length === 0) {
      errors.push('trainingEligible manifest requires at least one verified consent record');
    }
    if (Array.isArray(manifest.sources)) {
      for (const source of manifest.sources) {
        if (source.verified !== true || source.permissionStatus !== 'active' || !source.permissionId) {
          errors.push(`Source "${source.sourceId}" is not active and verified`);
        }
        if (source.authorizationBasis === 'verified_license' && source.licenseVerified !== true) {
          errors.push(`Source "${source.sourceId}" license is not verified`);
        }
        if (source.authorizationBasis === 'verified_license' && !source.licenseId?.trim()) {
          errors.push(`Source "${source.sourceId}" requires a licenseId`);
        }
      }
    }
    if (Array.isArray(manifest.consents)) {
      for (const consent of manifest.consents) {
        if (consent.status !== 'granted' || consent.verified !== true) {
          errors.push(`Consent "${consent.consentRecordId}" is not granted and verified`);
        }
      }
    }
  }

  return errors;
}

export function canonicalDatasetIntegrityString(manifest: UzslDatasetIntegrityManifest): string {
  return canonicalJsonStringify(manifest);
}

export { hashCanonicalObject };
