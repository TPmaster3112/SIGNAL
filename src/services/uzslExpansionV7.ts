import sourceInventoryJson from '../data/uzslSourceInventory.json';
import { UZSL_50_WORDS, resolveCanonicalCategory } from '../data/uzslVocabulary';
import { prioritizeExpansionCandidates } from './uzslExpansionEngine';
import type { UzSLDatasetRegistryEntry } from '../types/uzslDatasetRegistry';
import type { UzSLModelRegistryEntry } from '../types/uzslModelRegistry';
import type { UzSLEntry } from '../types/uzslVocabulary';
import type {
  UzSLBatchConceptV7,
  UzSLDataSourceRecord,
  UzSLEvidenceStatus,
  UzSLExpansionBatchV7,
  UzSLRoadmapMilestone,
  UzSLV7ClassCoverageEntry,
  UzSLV7ClassCoverageReport,
} from '../types/uzslExpansionV7';

export const UZSL_SOURCE_INVENTORY = sourceInventoryJson as UzSLDataSourceRecord[];

export const V7_MILESTONE_TARGETS = [50, 100, 250, 500, 1000, 2000] as const;

export function resolveEvidenceStatus(entry: UzSLEntry): UzSLEvidenceStatus {
  if (entry.recognitionStatus === 'trained' && entry.verified) return 'production_approved';
  if (entry.recognitionStatus === 'validated' && entry.verified) return 'eligible_for_training';
  if (entry.recognitionStatus === 'data_ready') return 'dataset_ready';
  if (entry.verificationStatus === 'linguistic_review') return 'linguistic_review_pending';
  if (entry.recognitionStatus === 'expansion_candidate') return 'linguistic_review_pending';
  return 'dictionary_concept';
}

export function buildExpansionRoadmap(
  entries: UzSLEntry[],
  datasets: UzSLDatasetRegistryEntry[],
  models: UzSLModelRegistryEntry[]
): UzSLRoadmapMilestone[] {
  const productionCount = entries.filter(
    (e) => e.recognitionStatus === 'trained' && e.verified
  ).length;
  const candidateCount = entries.filter(
    (e) => e.recognitionStatus === 'expansion_candidate'
  ).length;
  const dictionaryOnlyCount = entries.filter(
    (e) => e.recognitionStatus === 'dictionary'
  ).length;
  const existingNonAlphabetLexicon = productionCount + candidateCount + dictionaryOnlyCount;

  const reviewedNewCount = entries.filter(
    (e) => e.recognitionStatus !== 'trained' && e.verified
  ).length;
  const dataReadyCount = entries.filter(
    (e) => e.recognitionStatus === 'data_ready' || e.recognitionStatus === 'validated'
  ).length;

  const validDatasets = datasets.filter(
    (d) => d.status === 'validated' || d.status === 'approved_for_training'
  );
  const validDatasetClasses = new Set(validDatasets.flatMap((d) => d.classManifest));
  const experimentalTrainedClasses = models
    .filter((m) => !m.isImmutableBaseline && (m.approvalStatus === 'trained' || m.approvalStatus === 'evaluated' || m.approvalStatus === 'approved'))
    .reduce((max, m) => Math.max(max, m.numClasses - productionCount), 0);

  const actualTrainedTotal = productionCount + experimentalTrainedClasses;

  return V7_MILESTONE_TARGETS.map((target) => ({
    targetClasses: target,
    label:
      target === 50
        ? '50 (Current Production Baseline)'
        : target === 2000
          ? '2,000 (Long-Term Target)'
          : `${target.toLocaleString('en-US')} Classes Target`,
    existingProductionClasses: productionCount,
    uniqueCandidateConcepts: candidateCount,
    dictionaryOnlyConcepts: dictionaryOnlyCount,
    reservedFutureCapacity: Math.max(0, target - existingNonAlphabetLexicon),
    // Only the 50 baseline classes have model-checkpoint source backing; new candidates have 0
    sourceBackedSignConcepts: productionCount,
    linguisticallyReviewedConcepts: productionCount + reviewedNewCount,
    dataReadyClasses: dataReadyCount,
    classesWithValidDatasets: validDatasetClasses.size,
    classesEligibleForTraining: reviewedNewCount > 0 && validDatasetClasses.size > 0 ? Math.min(reviewedNewCount, validDatasetClasses.size) : 0,
    classesActuallyTrainedAndEvaluated: actualTrainedTotal,
    missingClassesToMilestone: Math.max(0, target - actualTrainedTotal),
    missingReviewedToMilestone: Math.max(0, target - (productionCount + reviewedNewCount)),
  }));
}

export function generateV7ExpansionBatches(entries: UzSLEntry[]): UzSLExpansionBatchV7[] {
  const prioritized = prioritizeExpansionCandidates(entries, { includeDictionary: true });
  const baselineIds = new Set(UZSL_50_WORDS.map((w) => w.id));

  // Prefer expansion_candidate entries first, then dictionary entries, preserving deterministic order
  const ordered = [
    ...prioritized.scoredCandidates.filter(
      (c) => !baselineIds.has(c.id) && c.entry.recognitionStatus === 'expansion_candidate'
    ),
    ...prioritized.scoredCandidates.filter(
      (c) => !baselineIds.has(c.id) && c.entry.recognitionStatus === 'dictionary'
    ),
  ];

  const toBatchConcept = (item: (typeof ordered)[number]): UzSLBatchConceptV7 => ({
    conceptId: item.id,
    latin: item.entry.latin,
    uzbek: item.entry.uzbek,
    english: item.entry.english,
    category: resolveCanonicalCategory(item.entry.category),
    evidenceStatus: resolveEvidenceStatus(item.entry),
    priorityScore: item.priorityScore,
    prioritizationFactors: item.factors.map((f) => ({
      name: f.name,
      score: f.score,
      maxScore: f.maxScore,
    })),
    approved: false,
  });

  const specs: Array<{
    batchId: string;
    batchName: string;
    targetMilestone: number;
    count: 50 | 150 | 250 | 500;
    offset: number;
  }> = [
    { batchId: 'v7-batch-1-plus50', batchName: 'Batch 1: First +50 Classes (50 -> 100)', targetMilestone: 100, count: 50, offset: 0 },
    { batchId: 'v7-batch-2-plus150', batchName: 'Batch 2: Next +150 Classes (100 -> 250)', targetMilestone: 250, count: 150, offset: 50 },
    { batchId: 'v7-batch-3-plus250', batchName: 'Batch 3: Next +250 Classes (250 -> 500)', targetMilestone: 500, count: 250, offset: 200 },
    { batchId: 'v7-batch-4-plus500', batchName: 'Batch 4: Next +500 Classes (500 -> 1,000)', targetMilestone: 1000, count: 500, offset: 450 },
  ];

  return specs.map((spec) => {
    const slice = ordered.slice(spec.offset, spec.offset + spec.count);
    const concepts = slice.map(toBatchConcept);
    const expansionCandidateCount = slice.filter(
      (item) => item.entry.recognitionStatus === 'expansion_candidate'
    ).length;
    const dictionaryConceptCount = slice.filter(
      (item) => item.entry.recognitionStatus === 'dictionary'
    ).length;
    return {
      batchId: spec.batchId,
      batchName: spec.batchName,
      targetMilestone: spec.targetMilestone,
      additionalClassCount: spec.count,
      expansionCandidateCount,
      dictionaryConceptCount,
      approved: false,
      isDeterministic: true,
      concepts,
    };
  });
}

export function buildV7ClassCoverageReport(
  batches: UzSLExpansionBatchV7[],
  datasets: UzSLDatasetRegistryEntry[]
): UzSLV7ClassCoverageReport {
  const validDatasetMap = new Map<string, UzSLDatasetRegistryEntry>();
  for (const ds of datasets) {
    if (ds.status === 'validated' || ds.status === 'approved_for_training') {
      for (const cls of ds.classManifest) {
        validDatasetMap.set(cls, ds);
      }
    }
  }

  const entries: UzSLV7ClassCoverageEntry[] = [];
  for (const batch of batches) {
    for (const c of batch.concepts) {
      const ds = validDatasetMap.get(c.conceptId);
      const sampleCount = ds ? ds.classDistribution[c.conceptId] ?? 0 : 0;
      const participantCount = ds ? ds.participantCount : 0;
      const hasSuitableSamples = sampleCount >= 15 && participantCount >= 3;
      const eligibleForTraining =
        hasSuitableSamples &&
        Boolean(ds?.participantSeparated) &&
        (c.evidenceStatus === 'eligible_for_training' || c.evidenceStatus === 'linguistically_reviewed');

      entries.push({
        conceptId: c.conceptId,
        batchId: batch.batchId,
        hasLegitimateSignSource: c.evidenceStatus === 'source_verified' || c.evidenceStatus === 'linguistically_reviewed' || c.evidenceStatus === 'eligible_for_training',
        hasSuitableSamples,
        sampleCount,
        participantCount,
        participantSeparatedSplitAvailable: Boolean(ds?.participantSeparated),
        featureSchemaCompatible: true,
        datasetValidationStatus: ds
          ? ds.status === 'approved_for_training'
            ? 'approved_for_training'
            : 'validated'
          : 'missing',
        eligibleForTraining,
      });
    }
  }

  return {
    schema: 'signal.uzsl.v7-class-coverage',
    schemaVersion: 1,
    totalTrackedClasses: entries.length,
    sourceBackedCount: entries.filter((e) => e.hasLegitimateSignSource).length,
    suitableSamplesCount: entries.filter((e) => e.hasSuitableSamples).length,
    eligibleForTrainingCount: entries.filter((e) => e.eligibleForTraining).length,
    inputRequirements: {
      rawVectorSize: 1662,
      sequenceLength: 32,
      featureDimensions: 708,
    },
    entries,
  };
}

function escapeCsvCell(value: string | number | boolean): string {
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export function exportV7BatchesAsCsv(batches: UzSLExpansionBatchV7[]): string {
  const headers = [
    'batchId',
    'targetMilestone',
    'conceptId',
    'uzbek',
    'latin',
    'english',
    'category',
    'evidenceStatus',
    'priorityScore',
    'approved',
  ];
  const rows: string[] = [];
  for (const batch of batches) {
    for (const c of batch.concepts) {
      rows.push(
        [
          batch.batchId,
          batch.targetMilestone,
          c.conceptId,
          c.uzbek,
          c.latin,
          c.english,
          c.category,
          c.evidenceStatus,
          c.priorityScore,
          c.approved,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }
  return [headers.join(','), ...rows].join('\n');
}
