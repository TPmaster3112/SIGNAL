export type UzSLRelationType =
  | 'broader'
  | 'narrower'
  | 'related'
  | 'synonym_candidate'
  | 'homonym'
  | 'contrast'
  | 'same_category';

export type UzSLRelationOrigin =
  | 'curated_lexical'
  | 'machine_suggested'
  | 'expert_reviewed';

export type UzSLRelationReviewStatus =
  | 'unreviewed'
  | 'awaiting_review'
  | 'reviewed'
  | 'rejected';

export interface UzSLSemanticRelation {
  id: string;
  sourceId: string;
  targetId: string;
  type: UzSLRelationType;
  origin: UzSLRelationOrigin;
  isSignLanguageVerified: boolean;
  evidence: string;
  confidence: number;
  reviewStatus: UzSLRelationReviewStatus;
  datasetVersion: string;
  reviewerNotes?: string;
}

export interface UzSLSemanticGraphValidationReport {
  invalidReferences: Array<{ relationId: string; missingConceptId: string }>;
  duplicateEdges: Array<{ key: string; relationIds: string[] }>;
  selfReferences: string[];
  contradictoryRelations: Array<{ pairKey: string; relationIds: string[]; reason: string }>;
  cycles: string[][];
  isValid: boolean;
}

export interface UzSLSemanticGraphStats {
  totalConcepts: number;
  totalRelations: number;
  byType: Record<UzSLRelationType, number>;
  byReviewStatus: Record<UzSLRelationReviewStatus, number>;
  byOrigin: Record<UzSLRelationOrigin, number>;
  orphanCount: number;
  unreviewedCount: number;
  signVerifiedCount: number;
}

export interface UzSLSemanticGraph {
  dataVersion: string;
  conceptIds: string[];
  conceptCategories: Record<string, string>;
  relations: UzSLSemanticRelation[];
  validation: UzSLSemanticGraphValidationReport;
}

export interface UzSLSemanticGraphExport {
  schema: 'signal.uzsl.semantic-graph';
  schemaVersion: 1;
  dataVersion: string;
  baselineManifestVersion: 'baseline-50-v1';
  sourceVocabularyVersion: string;
  integrityValidation: UzSLSemanticGraphValidationReport;
  relations: UzSLSemanticRelation[];
}
