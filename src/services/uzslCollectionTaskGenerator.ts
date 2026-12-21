import { resolveCanonicalCategory } from '../data/uzslVocabulary';
import type { UzSLCandidateScore, UzSLPriorityTier } from './uzslExpansionEngine';
import type {
  UzSLCollectionTask,
  UzSLCollectionTaskBatchManifest,
} from '../types/uzslCollectionTask';

export const COLLECTION_TASK_DATA_VERSION = 'v3.0.0';

export interface UzSLCollectionTaskOptions {
  batchId: string;
  manifestVersion?: string;
  categoryFilter?: string;
  priorityFilter?: UzSLPriorityTier | 'all';
  batchSize?: number;
  minSamplesPerConcept?: number;
  recommendedSamplesPerConcept?: number;
  minParticipantsPerConcept?: number;
  recommendedParticipantsPerConcept?: number;
  consentGateConfirmed?: boolean;
  reviewedConceptIds?: ReadonlySet<string>;
}

export function generateCollectionTaskBatch(
  scoredCandidates: UzSLCandidateScore[],
  options: UzSLCollectionTaskOptions
): UzSLCollectionTaskBatchManifest {
  const minSamples = Math.max(1, options.minSamplesPerConcept ?? 15);
  const recommendedSamples = Math.max(minSamples, options.recommendedSamplesPerConcept ?? 30);
  const minParticipants = Math.max(3, options.minParticipantsPerConcept ?? 3);
  const recommendedParticipants = Math.max(minParticipants, options.recommendedParticipantsPerConcept ?? 10);
  const batchSize = Math.max(1, options.batchSize ?? 25);
  const manifestVersion = options.manifestVersion ?? '3.0.0-planning';
  const consentGateConfirmed = options.consentGateConfirmed === true;

  const filtered = scoredCandidates
    .filter((item) => {
      if (options.categoryFilter && options.categoryFilter !== 'all') {
        if (resolveCanonicalCategory(item.entry.category) !== options.categoryFilter) {
          return false;
        }
      }
      if (options.priorityFilter && options.priorityFilter !== 'all') {
        if (item.priorityTier !== options.priorityFilter) return false;
      }
      return true;
    })
    .slice(0, batchSize);

  const tasks: UzSLCollectionTask[] = filtered.map((item) => {
    const linguisticReviewSatisfied =
      item.entry.verified || Boolean(options.reviewedConceptIds?.has(item.id));
    const isCollectionReady = linguisticReviewSatisfied && consentGateConfirmed;

    return {
      conceptId: item.id,
      displayGloss: item.entry.uzbek,
      latin: item.entry.latin,
      translation: item.entry.english,
      category: resolveCanonicalCategory(item.entry.category),
      readinessStage: item.readinessStatus,
      priorityTier: item.priorityTier,
      priorityScore: item.priorityScore,
      requiredSampleTarget: minSamples,
      recommendedSampleTarget: recommendedSamples,
      minParticipantTarget: minParticipants,
      recommendedParticipantTarget: recommendedParticipants,
      observedSamples: 0,
      observedParticipants: 0,
      reviewRequirements: item.reviewRequirements,
      linguisticReviewSatisfied,
      consentGateSatisfied: consentGateConfirmed,
      isCollectionReady,
      consentRequirement:
        'Explicit informed consent required; guardian/school approval required if minors participate.',
      provenanceRequirement:
        'Pseudonymous participantId, sessionId, human-marked sign boundaries, and 1662-dim landmark provenance.',
      manifestVersion,
    };
  });

  const manifest: UzSLCollectionTaskBatchManifest = {
    schema: 'signal.uzsl.collection-task-manifest',
    schemaVersion: 1,
    dataVersion: COLLECTION_TASK_DATA_VERSION,
    baselineManifestVersion: 'baseline-50-v1',
    sourceVocabularyVersion: 'v1.410',
    batchId: options.batchId,
    manifestVersion,
    planningNote:
      'Blank collection task planning manifest only. Targets are planning estimates, not proof of dataset quality or linguistic coverage.',
    planningTargets: {
      minParticipantsPerConcept: minParticipants,
      recommendedParticipantsPerConcept: recommendedParticipants,
      minSamplesPerConcept: minSamples,
      recommendedSamplesPerConcept: recommendedSamples,
    },
    summary: {
      totalTasks: tasks.length,
      collectionReadyTasks: tasks.filter((t) => t.isCollectionReady).length,
      blockedByLinguisticReview: tasks.filter((t) => !t.linguisticReviewSatisfied).length,
      blockedByConsentGate: tasks.filter((t) => !t.consentGateSatisfied).length,
      totalPlannedMinSamples: tasks.length * minSamples,
      totalPlannedRecommendedSamples: tasks.length * recommendedSamples,
    },
    integrityValidation: { isValid: true, errors: [] },
    tasks,
  };

  const errors = validateCollectionTaskManifest(manifest);
  manifest.integrityValidation = { isValid: errors.length === 0, errors };
  return manifest;
}

export function validateCollectionTaskManifest(payload: unknown): string[] {
  const errors: string[] = [];
  if (!payload || typeof payload !== 'object') {
    return ['Collection task manifest must be an object'];
  }
  const m = payload as Partial<UzSLCollectionTaskBatchManifest>;
  if (m.schema !== 'signal.uzsl.collection-task-manifest' || m.schemaVersion !== 1) {
    errors.push('Unsupported collection task manifest schema/version');
  }
  if (!m.batchId?.trim() || !m.manifestVersion?.trim()) {
    errors.push('batchId and manifestVersion are required');
  }
  if (!Array.isArray(m.tasks)) {
    errors.push('tasks array is required');
    return errors;
  }

  const seenIds = new Set<string>();
  m.tasks.forEach((task, idx) => {
    if (!task.conceptId?.trim()) errors.push(`tasks[${idx}].conceptId is required`);
    if (seenIds.has(task.conceptId)) errors.push(`Duplicate conceptId in tasks: ${task.conceptId}`);
    seenIds.add(task.conceptId);

    if (task.minParticipantTarget < 3) {
      errors.push(`tasks[${idx}].minParticipantTarget must be at least 3`);
    }
    if (task.requiredSampleTarget < 1) {
      errors.push(`tasks[${idx}].requiredSampleTarget must be positive`);
    }
    if (task.isCollectionReady && (!task.linguisticReviewSatisfied || !task.consentGateSatisfied)) {
      errors.push(
        `tasks[${idx}] (${task.conceptId}) cannot be isCollectionReady=true without linguisticReviewSatisfied and consentGateSatisfied`
      );
    }
  });

  return errors;
}

function escapeCsvCell(value: string | number | boolean): string {
  let str = String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCollectionTasksAsCsv(manifest: UzSLCollectionTaskBatchManifest): string {
  const headers = [
    'conceptId',
    'displayGloss',
    'latin',
    'translation',
    'category',
    'readinessStage',
    'priorityTier',
    'priorityScore',
    'requiredSampleTarget',
    'recommendedSampleTarget',
    'minParticipantTarget',
    'recommendedParticipantTarget',
    'linguisticReviewSatisfied',
    'consentGateSatisfied',
    'isCollectionReady',
    'manifestVersion',
  ];
  const rows = manifest.tasks.map((t) =>
    [
      t.conceptId,
      t.displayGloss,
      t.latin,
      t.translation,
      t.category,
      t.readinessStage,
      t.priorityTier,
      t.priorityScore,
      t.requiredSampleTarget,
      t.recommendedSampleTarget,
      t.minParticipantTarget,
      t.recommendedParticipantTarget,
      t.linguisticReviewSatisfied,
      t.consentGateSatisfied,
      t.isCollectionReady,
      t.manifestVersion,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}
