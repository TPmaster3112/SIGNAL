export type UzSLEvidenceStatus =
  | 'dictionary_concept'
  | 'source_identified'
  | 'source_verified'
  | 'linguistic_review_pending'
  | 'linguistically_reviewed'
  | 'data_collection_ready'
  | 'dataset_ready'
  | 'eligible_for_training'
  | 'trained'
  | 'evaluated'
  | 'production_approved';

export type UzSLSourceCategory =
  | 'uzsl_dynamic'
  | 'uzsl_alphabet_only'
  | 'uzsl_dictionary_project'
  | 'uzsl_paper_no_data'
  | 'spoken_uzbek_text'
  | 'other_sign_language'
  | 'general_hand_gesture';

export interface UzSLDataSourceRecord {
  sourceId: string;
  name: string;
  url: string;
  creator: string;
  languageCovered: string;
  sourceCategory: UzSLSourceCategory;
  description: string;
  documentedClasses: number | null;
  documentedParticipants: number | null;
  formats: string[];
  license: string;
  researchPermitted: boolean | 'unclear';
  commercialPermitted: boolean | 'unclear';
  containsRealUzSL: boolean;
  mappableToSignal: boolean;
  authorizationStatus: 'authorized_baseline' | 'permission_required' | 'not_applicable' | 'excluded';
  notes: string;
}

export interface UzSLRoadmapMilestone {
  targetClasses: 50 | 100 | 250 | 500 | 1000 | 2000;
  label: string;
  existingProductionClasses: number;
  uniqueCandidateConcepts: number;
  dictionaryOnlyConcepts: number;
  reservedFutureCapacity: number;
  sourceBackedSignConcepts: number;
  linguisticallyReviewedConcepts: number;
  dataReadyClasses: number;
  classesWithValidDatasets: number;
  classesEligibleForTraining: number;
  classesActuallyTrainedAndEvaluated: number;
  missingClassesToMilestone: number;
  missingReviewedToMilestone: number;
}

export interface UzSLBatchConceptV7 {
  conceptId: string;
  latin: string;
  uzbek: string;
  english: string;
  category: string;
  evidenceStatus: UzSLEvidenceStatus;
  priorityScore: number;
  prioritizationFactors: Array<{ name: string; score: number; maxScore: number }>;
  approved: false;
}

export interface UzSLExpansionBatchV7 {
  batchId: string;
  batchName: string;
  targetMilestone: number;
  additionalClassCount: 50 | 150 | 250 | 500;
  expansionCandidateCount: number;
  dictionaryConceptCount: number;
  approved: false;
  isDeterministic: true;
  concepts: UzSLBatchConceptV7[];
}

export interface UzSLV7ClassCoverageEntry {
  conceptId: string;
  batchId: string;
  hasLegitimateSignSource: boolean;
  hasSuitableSamples: boolean;
  sampleCount: number;
  participantCount: number;
  participantSeparatedSplitAvailable: boolean;
  featureSchemaCompatible: boolean;
  datasetValidationStatus: 'missing' | 'draft' | 'validated' | 'approved_for_training';
  eligibleForTraining: boolean;
}

export interface UzSLV7ClassCoverageReport {
  schema: 'signal.uzsl.v7-class-coverage';
  schemaVersion: 1;
  totalTrackedClasses: number;
  sourceBackedCount: number;
  suitableSamplesCount: number;
  eligibleForTrainingCount: number;
  inputRequirements: {
    rawVectorSize: 1662;
    sequenceLength: 32;
    featureDimensions: 708;
  };
  entries: UzSLV7ClassCoverageEntry[];
}
