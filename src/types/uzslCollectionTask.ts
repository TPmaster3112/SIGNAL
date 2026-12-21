import type { UzSLPriorityTier, UzSLReadinessStage } from '../services/uzslExpansionEngine';

export interface UzSLCollectionTask {
  conceptId: string;
  displayGloss: string;
  latin: string;
  translation: string;
  category: string;
  readinessStage: UzSLReadinessStage;
  priorityTier: UzSLPriorityTier;
  priorityScore: number;
  requiredSampleTarget: number;
  recommendedSampleTarget: number;
  minParticipantTarget: number;
  recommendedParticipantTarget: number;
  observedSamples: number;
  observedParticipants: number;
  reviewRequirements: string[];
  linguisticReviewSatisfied: boolean;
  consentGateSatisfied: boolean;
  isCollectionReady: boolean;
  consentRequirement: string;
  provenanceRequirement: string;
  manifestVersion: string;
}

export interface UzSLCollectionTaskBatchManifest {
  schema: 'signal.uzsl.collection-task-manifest';
  schemaVersion: 1;
  dataVersion: string;
  baselineManifestVersion: 'baseline-50-v1';
  sourceVocabularyVersion: string;
  batchId: string;
  manifestVersion: string;
  planningNote: string;
  planningTargets: {
    minParticipantsPerConcept: number;
    recommendedParticipantsPerConcept: number;
    minSamplesPerConcept: number;
    recommendedSamplesPerConcept: number;
  };
  summary: {
    totalTasks: number;
    collectionReadyTasks: number;
    blockedByLinguisticReview: number;
    blockedByConsentGate: number;
    totalPlannedMinSamples: number;
    totalPlannedRecommendedSamples: number;
  };
  integrityValidation: {
    isValid: boolean;
    errors: string[];
  };
  tasks: UzSLCollectionTask[];
}
