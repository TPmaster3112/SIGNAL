import {
  BASELINE_50_IDS,
  UZSL_50_WORDS,
  UZSL_CATEGORIES,
  resolveCanonicalCategory,
  toUzbekSearchKey,
} from '../data/uzslVocabulary';
import type { UzSLEntry } from '../types/uzslVocabulary';

// ---------------------------------------------------------------------------
// 1. Class Readiness Pipeline (8 explicit sequential stages)
// ---------------------------------------------------------------------------

export const READINESS_STAGES = [
  'dictionary',
  'expansion_candidate',
  'linguistic_review_pending',
  'linguistically_reviewed',
  'data_collection_ready',
  'dataset_ready',
  'evaluation_ready',
  'validated',
] as const;

export type UzSLReadinessStage = (typeof READINESS_STAGES)[number];

export interface UzSLStageMeta {
  stage: UzSLReadinessStage;
  order: number;
  label: string;
  validationDomain: 'lexical' | 'linguistic' | 'technical' | 'dual';
  description: string;
}

export const READINESS_STAGE_META: Record<UzSLReadinessStage, UzSLStageMeta> = {
  dictionary: {
    stage: 'dictionary',
    order: 0,
    label: 'Dictionary',
    validationDomain: 'lexical',
    description: 'Lexical entry only; not yet nominated for UzSL sign expansion.',
  },
  expansion_candidate: {
    stage: 'expansion_candidate',
    order: 1,
    label: 'Expansion Candidate',
    validationDomain: 'lexical',
    description: 'Nominated concept awaiting UzSL linguistic review.',
  },
  linguistic_review_pending: {
    stage: 'linguistic_review_pending',
    order: 2,
    label: 'Linguistic Review Pending',
    validationDomain: 'linguistic',
    description: 'Queued for Deaf UzSL signer/linguist gloss and regional variant review.',
  },
  linguistically_reviewed: {
    stage: 'linguistically_reviewed',
    order: 3,
    label: 'Linguistically Reviewed',
    validationDomain: 'linguistic',
    description: 'UzSL gloss, meaning, and gesture description approved by qualified reviewer.',
  },
  data_collection_ready: {
    stage: 'data_collection_ready',
    order: 4,
    label: 'Data Collection Ready',
    validationDomain: 'technical',
    description: 'Approved in a collection manifest; ready for consented landmark recording.',
  },
  dataset_ready: {
    stage: 'dataset_ready',
    order: 5,
    label: 'Dataset Ready',
    validationDomain: 'technical',
    description: 'Consented, multi-participant landmark recordings pass quality & coverage checks.',
  },
  evaluation_ready: {
    stage: 'evaluation_ready',
    order: 6,
    label: 'Evaluation Ready',
    validationDomain: 'technical',
    description: 'Participant-held-out evaluation benchmark completed without baseline regression.',
  },
  validated: {
    stage: 'validated',
    order: 7,
    label: 'Validated',
    validationDomain: 'dual',
    description: 'Passed both linguistic/signer validation and technical evaluation.',
  },
};

export interface UzSLStageTransitionContext {
  linguistReviewerId?: string;
  glossApproved?: boolean;
  gestureDescription?: string;
  gestureMetadataReviewed?: boolean;
  collectionManifestId?: string;
  datasetValidated?: boolean;
  participantCount?: number;
  sampleCount?: number;
  evaluationPassed?: boolean;
}

export interface UzSLStageTransitionCheck {
  allowed: boolean;
  reason?: string;
  requiredDomain: 'lexical' | 'linguistic' | 'technical' | 'dual';
}

export function resolveReadinessStage(entry: UzSLEntry): UzSLReadinessStage {
  if (entry.recognitionStatus === 'trained' || entry.recognitionStatus === 'validated') {
    return 'validated';
  }
  if (entry.recognitionStatus === 'data_ready') {
    return 'dataset_ready';
  }
  if (entry.verificationStatus === 'linguistic_review') {
    return 'linguistic_review_pending';
  }
  if (entry.recognitionStatus === 'expansion_candidate') {
    return 'expansion_candidate';
  }
  return 'dictionary';
}

export function canTransitionStage(
  from: UzSLReadinessStage,
  to: UzSLReadinessStage,
  context: UzSLStageTransitionContext = {}
): UzSLStageTransitionCheck {
  const fromIdx = READINESS_STAGES.indexOf(from);
  const toIdx = READINESS_STAGES.indexOf(to);
  const targetMeta = READINESS_STAGE_META[to];

  if (fromIdx === -1 || toIdx === -1) {
    return { allowed: false, reason: 'Unknown readiness stage.', requiredDomain: 'lexical' };
  }
  if (toIdx === fromIdx) {
    return { allowed: false, reason: 'Entry is already at this stage.', requiredDomain: targetMeta.validationDomain };
  }
  if (toIdx !== fromIdx + 1) {
    return {
      allowed: false,
      reason: `Cannot skip stages: "${from}" must advance sequentially to "${READINESS_STAGES[fromIdx + 1]}" before "${to}".`,
      requiredDomain: targetMeta.validationDomain,
    };
  }

  if (to === 'linguistically_reviewed') {
    if (!context.linguistReviewerId?.trim() || !context.glossApproved || !context.gestureDescription?.trim()) {
      return {
        allowed: false,
        reason: 'Linguistic validation requires linguistReviewerId, glossApproved=true, and gestureDescription.',
        requiredDomain: 'linguistic',
      };
    }
  }

  if (to === 'data_collection_ready') {
    if (!context.collectionManifestId?.trim() || !context.linguistReviewerId?.trim() || !context.glossApproved) {
      return {
        allowed: false,
        reason: 'Collection readiness requires collectionManifestId, linguistReviewerId, and glossApproved=true.',
        requiredDomain: 'technical',
      };
    }
  }

  if (to === 'dataset_ready') {
    if (!context.datasetValidated || (context.participantCount ?? 0) < 3 || (context.sampleCount ?? 0) < 15) {
      return {
        allowed: false,
        reason: 'Dataset readiness requires datasetValidated=true, >=3 participants, and >=15 samples.',
        requiredDomain: 'technical',
      };
    }
  }

  if (to === 'evaluation_ready' && !context.evaluationPassed) {
    return {
      allowed: false,
      reason: 'Evaluation readiness requires evaluationPassed=true on participant-held-out data.',
      requiredDomain: 'technical',
    };
  }

  if (to === 'validated') {
    if (!context.linguistReviewerId?.trim() || !context.glossApproved || !context.evaluationPassed) {
      return {
        allowed: false,
        reason: 'Final validation requires both linguistic approval and passed technical evaluation.',
        requiredDomain: 'dual',
      };
    }
  }

  return { allowed: true, requiredDomain: targetMeta.validationDomain };
}

export function transitionStage(
  from: UzSLReadinessStage,
  to: UzSLReadinessStage,
  context: UzSLStageTransitionContext = {}
): { ok: true; stage: UzSLReadinessStage } | { ok: false; error: string } {
  const check = canTransitionStage(from, to, context);
  if (!check.allowed) {
    return { ok: false, error: check.reason || 'Transition not allowed.' };
  }
  return { ok: true, stage: to };
}

// ---------------------------------------------------------------------------
// 2. Candidate Prioritization Engine
// ---------------------------------------------------------------------------

export type UzSLPriorityTier = 'P1-Critical' | 'P2-High' | 'P3-Medium' | 'P4-Low';

export interface UzSLScoreFactor {
  name: string;
  score: number;
  maxScore: number;
  reason: string;
}

export interface UzSLCandidateScore {
  id: string;
  entry: UzSLEntry;
  priorityScore: number;
  priorityTier: UzSLPriorityTier;
  factors: UzSLScoreFactor[];
  missingMetadata: string[];
  reviewRequirements: string[];
  readinessStatus: UzSLReadinessStage;
}

const CATEGORY_IMPORTANCE: Record<string, number> = {
  communication: 18,
  health: 17,
  family: 17,
  actions: 16,
  food: 15,
  time: 15,
  numbers: 15,
  people: 14,
  places: 14,
  transport: 13,
  education: 13,
  emotions: 13,
  body: 13,
  home: 12,
  technology: 12,
  society: 11,
  colors: 11,
  clothing: 11,
  nature: 10,
  animals: 10,
  alphabet: 6,
};

const HIGH_UTILITY_POS = new Set(['phrase', 'question', 'pronoun', 'interjection', 'verb', 'numeral']);

export function buildBaselineCategoryCounts(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of UZSL_50_WORDS) {
    const cat = resolveCanonicalCategory(entry.category);
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  return counts;
}

export function scoreExpansionCandidate(
  entry: UzSLEntry,
  context: {
    baselineCategoryCounts?: Map<string, number>;
    nearDuplicateIds?: Set<string>;
  } = {}
): UzSLCandidateScore {
  const baselineCounts = context.baselineCategoryCounts || buildBaselineCategoryCounts();
  const canonicalCat = resolveCanonicalCategory(entry.category);
  const factors: UzSLScoreFactor[] = [];
  const missingMetadata: string[] = [];

  // 1. Category importance (0-18)
  const catScore = CATEGORY_IMPORTANCE[canonicalCat] ?? 10;
  factors.push({
    name: 'Category importance',
    score: catScore,
    maxScore: 18,
    reason: `Category "${canonicalCat}" priority weight.`,
  });

  // 2. Everyday communication usefulness (0-18)
  let commScore = 10;
  if (entry.partOfSpeech && HIGH_UTILITY_POS.has(entry.partOfSpeech)) {
    commScore += 5;
  } else if (entry.partOfSpeech === 'noun' || entry.partOfSpeech === 'adjective') {
    commScore += 3;
  }
  if (!entry.latin.includes('(') && entry.latin.split(/\s+/).length <= 2) {
    commScore += 3;
  }
  commScore = Math.min(18, commScore);
  factors.push({
    name: 'Everyday communication usefulness',
    score: commScore,
    maxScore: 18,
    reason: `POS "${entry.partOfSpeech || 'unspecified'}" and concise lexical form.`,
  });

  // 3. Vocabulary coverage gap vs 50-class baseline (0-12)
  const baselineInCat = baselineCounts.get(canonicalCat) || 0;
  const coverageScore = baselineInCat === 0 ? 12 : baselineInCat <= 2 ? 9 : baselineInCat <= 5 ? 6 : 4;
  factors.push({
    name: 'Baseline coverage gap',
    score: coverageScore,
    maxScore: 12,
    reason: `${baselineInCat} class(es) currently in 50-class baseline for "${canonicalCat}".`,
  });

  // 4. Translation completeness (0-14)
  let transScore = 0;
  if (entry.uzbek?.trim()) transScore += 5;
  else missingMetadata.push('uzbek');
  if (entry.latin?.trim()) transScore += 5;
  else missingMetadata.push('latin');
  if (entry.english?.trim() && !entry.uncertainTranslation) transScore += 4;
  else if (entry.english?.trim()) transScore += 2;
  else missingMetadata.push('english');
  factors.push({
    name: 'Translation completeness',
    score: transScore,
    maxScore: 14,
    reason: entry.uncertainTranslation
      ? 'Translations present but flagged as uncertain.'
      : 'Cyrillic, Latin, and English translations checked.',
  });

  // 5. Metadata completeness (0-12)
  let metaScore = 0;
  if (entry.partOfSpeech) metaScore += 4;
  else missingMetadata.push('partOfSpeech');
  if (entry.definition?.trim()) metaScore += 5;
  else missingMetadata.push('definition');
  if (entry.usageNotes?.trim() || entry.notes?.trim()) metaScore += 3;
  else missingMetadata.push('usageNotes');
  factors.push({
    name: 'Metadata completeness',
    score: metaScore,
    maxScore: 12,
    reason: missingMetadata.length === 0 ? 'All core lexical fields populated.' : `Missing: ${missingMetadata.join(', ')}.`,
  });

  // 6. Duplicate & synonym risk (0-10)
  const hasNearDup = context.nearDuplicateIds?.has(entry.id) ?? false;
  const dupScore = hasNearDup ? 4 : 10;
  factors.push({
    name: 'Duplicate & synonym safety',
    score: dupScore,
    maxScore: 10,
    reason: hasNearDup ? 'Near-duplicate or parenthetical variant detected; needs disambiguation.' : 'No near-duplicate collision detected.',
  });

  // 7. Linguistic review status (0-8)
  const reviewScore = entry.verified ? 8 : entry.verificationStatus === 'linguistic_review' ? 4 : 0;
  factors.push({
    name: 'Linguistic review status',
    score: reviewScore,
    maxScore: 8,
    reason: entry.verified ? 'Linguistically verified.' : 'Awaiting Deaf UzSL signer/linguist review.',
  });

  // 8. Dataset readiness (0-8)
  const hasRefs = Array.isArray(entry.datasetRefs) && entry.datasetRefs.length > 0;
  const dataScore = entry.recognitionStatus === 'data_ready' || entry.recognitionStatus === 'validated' ? 8 : hasRefs ? 4 : 0;
  factors.push({
    name: 'Dataset readiness',
    score: dataScore,
    maxScore: 8,
    reason: dataScore > 0 ? 'Dataset reference or authorized recordings linked.' : 'No landmark recordings collected yet.',
  });

  const priorityScore = factors.reduce((sum, f) => sum + f.score, 0);
  const priorityTier: UzSLPriorityTier =
    priorityScore >= 78
      ? 'P1-Critical'
      : priorityScore >= 68
        ? 'P2-High'
        : priorityScore >= 55
          ? 'P3-Medium'
          : 'P4-Low';

  const reviewRequirements: string[] = [];
  if (!entry.verified) {
    reviewRequirements.push('Deaf UzSL signer/linguist gloss & regional variant confirmation');
    reviewRequirements.push('Reviewed gesture description before collection manifest');
  }
  if (hasNearDup) {
    reviewRequirements.push('Disambiguate near-duplicate/variant form');
  }
  if (dataScore === 0) {
    reviewRequirements.push('Consented landmark recordings (>=3 signers, >=15 segments)');
  }

  return {
    id: entry.id,
    entry,
    priorityScore,
    priorityTier,
    factors,
    missingMetadata,
    reviewRequirements,
    readinessStatus: resolveReadinessStage(entry),
  };
}

export interface UzSLPrioritizationSummary {
  scoredCandidates: UzSLCandidateScore[];
  priorityDistribution: Record<UzSLPriorityTier, number>;
  meanScore: number;
  metadataCompletenessRate: number;
}

export function prioritizeExpansionCandidates(
  entries: UzSLEntry[],
  options: { includeDictionary?: boolean; nearDuplicateIds?: Set<string> } = {}
): UzSLPrioritizationSummary {
  const baselineCounts = buildBaselineCategoryCounts();
  const candidates = entries.filter((entry) =>
    options.includeDictionary
      ? entry.recognitionStatus === 'expansion_candidate' || entry.recognitionStatus === 'dictionary'
      : entry.recognitionStatus === 'expansion_candidate'
  );

  const scoredCandidates = candidates
    .map((entry) =>
      scoreExpansionCandidate(entry, {
        baselineCategoryCounts: baselineCounts,
        nearDuplicateIds: options.nearDuplicateIds,
      })
    )
    .sort((a, b) => b.priorityScore - a.priorityScore || a.id.localeCompare(b.id));

  const priorityDistribution: Record<UzSLPriorityTier, number> = {
    'P1-Critical': 0,
    'P2-High': 0,
    'P3-Medium': 0,
    'P4-Low': 0,
  };

  let scoreSum = 0;
  let completeMetaCount = 0;
  for (const item of scoredCandidates) {
    priorityDistribution[item.priorityTier] += 1;
    scoreSum += item.priorityScore;
    if (item.missingMetadata.length === 0) completeMetaCount += 1;
  }

  return {
    scoredCandidates,
    priorityDistribution,
    meanScore: scoredCandidates.length ? Number((scoreSum / scoredCandidates.length).toFixed(2)) : 0,
    metadataCompletenessRate: scoredCandidates.length
      ? Number((completeMetaCount / scoredCandidates.length).toFixed(4))
      : 0,
  };
}

// ---------------------------------------------------------------------------
// 3. Vocabulary Quality Engine
// ---------------------------------------------------------------------------

export interface UzSLQualityReport {
  checkedCount: number;
  duplicateIds: string[];
  duplicateNormalizedConcepts: Array<{ key: string; ids: string[] }>;
  latinCyrillicInconsistencies: Array<{ id: string; latin: string; uzbek: string }>;
  missingEnglishTranslations: string[];
  emptyDefinitions: string[];
  invalidCategories: Array<{ id: string; category: string }>;
  inconsistentRecognitionStatuses: Array<{ id: string; reason: string }>;
  suspiciousTranslations: Array<{ id: string; reason: string }>;
  nearDuplicates: Array<{ baseKey: string; ids: string[] }>;
  synonymCandidates: Array<{ englishKey: string; category: string; ids: string[] }>;
  totalIssues: number;
}

const VALID_CATEGORY_IDS = new Set(UZSL_CATEGORIES.map((c) => c.id));
const LEGACY_BASELINE_CATEGORIES = new Set([
  'greetings', 'seasons', 'common', 'adjectives', 'clothing', 'time', 'places',
  'objects', 'sports', 'polite', 'technology', 'communication', 'education',
  'food', 'transport', 'arts', 'verbs', 'animals', 'activities', 'nature', 'hygiene',
]);

function normalizeScriptKeyForComparison(value: string): string {
  return toUzbekSearchKey(value)
    .replace(/ts/g, 's')
    .replace(/ye/g, 'e')
    .replace(/yo/g, 'o')
    .replace(/yu/g, 'u')
    .replace(/ya/g, 'a')
    .replace(/['’‘`ʻʼʹ\s-]/g, '');
}

export function runVocabularyQualityCheck(
  entries: UzSLEntry[],
  baselineIds: ReadonlySet<string> = BASELINE_50_IDS
): UzSLQualityReport {
  const idCounts = new Map<string, number>();
  const conceptMap = new Map<string, string[]>();
  const nearDupMap = new Map<string, string[]>();
  const synonymMap = new Map<string, { englishKey: string; category: string; ids: string[] }>();

  const latinCyrillicInconsistencies: Array<{ id: string; latin: string; uzbek: string }> = [];
  const missingEnglishTranslations: string[] = [];
  const emptyDefinitions: string[] = [];
  const invalidCategories: Array<{ id: string; category: string }> = [];
  const inconsistentRecognitionStatuses: Array<{ id: string; reason: string }> = [];
  const suspiciousTranslations: Array<{ id: string; reason: string }> = [];

  for (const entry of entries) {
    idCounts.set(entry.id, (idCounts.get(entry.id) || 0) + 1);

    const canonicalCat = resolveCanonicalCategory(entry.category);
    const conceptKey = `${entry.latin.toLocaleLowerCase('uz-UZ').replace(/[’‘`ʻʼʹ]/g, "'").trim()}::${canonicalCat}`;
    const conceptList = conceptMap.get(conceptKey) || [];
    conceptList.push(entry.id);
    conceptMap.set(conceptKey, conceptList);

    // Near-duplicate key strips parenthetical qualifiers e.g. "oshxona (kafe)" -> "oshxona"
    const strippedLatin = entry.latin.replace(/\s*\([^)]*\)\s*/g, '').trim();
    const nearKey = `${toUzbekSearchKey(strippedLatin)}::${canonicalCat}`;
    const nearList = nearDupMap.get(nearKey) || [];
    nearList.push(entry.id);
    nearDupMap.set(nearKey, nearList);

    // Latin/Cyrillic consistency check (skip alphabet reference where W->В etc. is intentional)
    if (entry.recognitionStatus !== 'alphabet') {
      const latKey = normalizeScriptKeyForComparison(entry.latin);
      const cyrKey = normalizeScriptKeyForComparison(entry.uzbek);
      if (latKey && cyrKey && latKey !== cyrKey) {
        latinCyrillicInconsistencies.push({ id: entry.id, latin: entry.latin, uzbek: entry.uzbek });
      }
    }

    if (!entry.english?.trim()) {
      missingEnglishTranslations.push(entry.id);
    } else if (entry.uncertainTranslation) {
      suspiciousTranslations.push({ id: entry.id, reason: 'Flagged as uncertainTranslation' });
    }

    if (entry.recognitionStatus !== 'trained' && entry.recognitionStatus !== 'alphabet' && !entry.definition?.trim()) {
      emptyDefinitions.push(entry.id);
    }

    if (!VALID_CATEGORY_IDS.has(entry.category) && !(baselineIds.has(entry.id) && LEGACY_BASELINE_CATEGORIES.has(entry.category))) {
      invalidCategories.push({ id: entry.id, category: entry.category });
    }

    if (entry.recognitionStatus === 'trained' && !baselineIds.has(entry.id)) {
      inconsistentRecognitionStatuses.push({ id: entry.id, reason: 'Marked trained outside baseline 50 IDs' });
    }
    if (entry.recognitionStatus !== 'trained' && entry.verified) {
      inconsistentRecognitionStatuses.push({ id: entry.id, reason: 'Verified=true on non-trained entry' });
    }

    // Synonym candidate detection by normalized English core meaning within same category
    if (entry.english?.trim() && entry.recognitionStatus !== 'alphabet') {
      const engCore = entry.english.split('/')[0].replace(/\([^)]*\)/g, '').trim().toLowerCase();
      if (engCore.length >= 3) {
        const synKey = `${engCore}::${canonicalCat}`;
        const existing = synonymMap.get(synKey) || { englishKey: engCore, category: canonicalCat, ids: [] };
        existing.ids.push(entry.id);
        synonymMap.set(synKey, existing);
      }
    }
  }

  const duplicateIds = [...idCounts.entries()].filter(([, c]) => c > 1).map(([id]) => id);
  const duplicateNormalizedConcepts = [...conceptMap.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([key, ids]) => ({ key, ids }));
  const nearDuplicates = [...nearDupMap.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([baseKey, ids]) => ({ baseKey, ids }));
  const synonymCandidates = [...synonymMap.values()].filter((group) => group.ids.length > 1);

  const totalIssues =
    duplicateIds.length +
    duplicateNormalizedConcepts.length +
    latinCyrillicInconsistencies.length +
    missingEnglishTranslations.length +
    emptyDefinitions.length +
    invalidCategories.length +
    inconsistentRecognitionStatuses.length +
    suspiciousTranslations.length +
    nearDuplicates.length +
    synonymCandidates.length;

  return {
    checkedCount: entries.length,
    duplicateIds,
    duplicateNormalizedConcepts,
    latinCyrillicInconsistencies,
    missingEnglishTranslations,
    emptyDefinitions,
    invalidCategories,
    inconsistentRecognitionStatuses,
    suspiciousTranslations,
    nearDuplicates,
    synonymCandidates,
    totalIssues,
  };
}

// ---------------------------------------------------------------------------
// 4. Versioned Batch Expansion Manifests
// ---------------------------------------------------------------------------

export const BASELINE_CHECKPOINT_SHA256 =
  'af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065';

export interface UzSLBatchManifestEntry {
  id: string;
  gloss: string;
  latin: string;
  english: string;
  category: string;
  outputIndex: number;
  isBaseline: boolean;
  priorityScore?: number;
  priorityTier?: UzSLPriorityTier;
  readinessStage: UzSLReadinessStage;
  reviewStatus: 'baseline_approved' | 'pending_review' | 'approved';
  eligibleForTraining: boolean;
  source: string;
}

export interface UzSLBatchExpansionManifest {
  schema: 'signal.uzsl.expansion-batch-manifest';
  schemaVersion: 1;
  manifestVersion: string;
  batchId: string;
  language: 'uzsl';
  generatedFor: 'offline-linguistic-review-and-collection-planning';
  baselineCompatibility: {
    modelVersion: 'baseline-50-v1';
    checkpointSha256: string;
    preservedPrefixCount: number;
    preprocessingContract: {
      rawVectorSize: 1662;
      sequenceFrames: 32;
      channels: 708;
    };
  };
  dataProvenance: {
    lexiconSource: string;
    requiresConsentedRecordings: true;
    syntheticDataPermitted: false;
  };
  classes: UzSLBatchManifestEntry[];
}

export function generateBatchExpansionManifest(
  scoredCandidates: UzSLCandidateScore[],
  options: {
    batchId: string;
    manifestVersion: string;
    batchSize?: number;
    categoryFilter?: string;
    tierFilter?: UzSLPriorityTier;
  }
): UzSLBatchExpansionManifest {
  const batchSize = Math.max(1, options.batchSize ?? 50);
  const filtered = scoredCandidates
    .filter((item) => {
      if (options.categoryFilter && options.categoryFilter !== 'all') {
        if (resolveCanonicalCategory(item.entry.category) !== options.categoryFilter) return false;
      }
      if (options.tierFilter && item.priorityTier !== options.tierFilter) return false;
      return !BASELINE_50_IDS.has(item.id);
    })
    .slice(0, batchSize);

  const baselineEntries: UzSLBatchManifestEntry[] = UZSL_50_WORDS.map((word, index) => ({
    id: word.id,
    gloss: word.uzbek,
    latin: word.latin,
    english: word.english,
    category: resolveCanonicalCategory(word.category),
    outputIndex: index,
    isBaseline: true,
    readinessStage: 'validated',
    reviewStatus: 'baseline_approved',
    eligibleForTraining: true,
    source: word.source,
  }));

  const candidateEntries: UzSLBatchManifestEntry[] = filtered.map((item, idx) => ({
    id: item.id,
    gloss: item.entry.uzbek,
    latin: item.entry.latin,
    english: item.entry.english,
    category: resolveCanonicalCategory(item.entry.category),
    outputIndex: baselineEntries.length + idx,
    isBaseline: false,
    priorityScore: item.priorityScore,
    priorityTier: item.priorityTier,
    readinessStage: item.readinessStatus,
    reviewStatus: item.entry.verified ? 'approved' : 'pending_review',
    eligibleForTraining: item.readinessStatus === 'validated' && item.entry.verified,
    source: item.entry.source,
  }));

  return {
    schema: 'signal.uzsl.expansion-batch-manifest',
    schemaVersion: 1,
    manifestVersion: options.manifestVersion,
    batchId: options.batchId,
    language: 'uzsl',
    generatedFor: 'offline-linguistic-review-and-collection-planning',
    baselineCompatibility: {
      modelVersion: 'baseline-50-v1',
      checkpointSha256: BASELINE_CHECKPOINT_SHA256,
      preservedPrefixCount: baselineEntries.length,
      preprocessingContract: {
        rawVectorSize: 1662,
        sequenceFrames: 32,
        channels: 708,
      },
    },
    dataProvenance: {
      lexiconSource: 'signal-curated-lexicon-v1',
      requiresConsentedRecordings: true,
      syntheticDataPermitted: false,
    },
    classes: [...baselineEntries, ...candidateEntries],
  };
}

export function validateBatchManifestCompatibility(
  manifest: UzSLBatchExpansionManifest,
  baselineIds: readonly string[] = UZSL_50_WORDS.map((w) => w.id)
): string[] {
  const errors: string[] = [];
  if (manifest.schema !== 'signal.uzsl.expansion-batch-manifest' || manifest.schemaVersion !== 1) {
    errors.push('Invalid batch manifest schema or version');
  }
  if (manifest.baselineCompatibility?.checkpointSha256 !== BASELINE_CHECKPOINT_SHA256) {
    errors.push('Baseline checkpoint SHA-256 mismatch');
  }
  if (manifest.classes.length < baselineIds.length) {
    errors.push('Manifest has fewer classes than the 50-class baseline');
    return errors;
  }
  const prefixMatches = baselineIds.every(
    (id, index) => manifest.classes[index]?.id === id && manifest.classes[index]?.outputIndex === index
  );
  if (!prefixMatches) {
    errors.push('Manifest does not preserve the exact 50-class baseline prefix and outputIndex order');
  }
  const seen = new Set<string>();
  manifest.classes.forEach((entry, idx) => {
    if (seen.has(entry.id)) errors.push(`Duplicate class ID in batch manifest: ${entry.id}`);
    seen.add(entry.id);
    if (entry.outputIndex !== idx) errors.push(`Non-sequential outputIndex at ${entry.id}`);
    if (!entry.isBaseline && entry.eligibleForTraining && entry.reviewStatus !== 'approved') {
      errors.push(`Unreviewed candidate ${entry.id} cannot be marked eligibleForTraining`);
    }
  });
  return errors;
}
