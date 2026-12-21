export type UzSLRecognitionStatus =
  | 'trained'
  | 'validated'
  | 'data_ready'
  | 'expansion_candidate'
  | 'dictionary'
  | 'alphabet'
  | 'pending';

export type UzSLVerificationStatus =
  | 'baseline_trained'
  | 'validated'
  | 'data_ready'
  | 'linguistic_review'
  | 'unverified';

export type UzSLPartOfSpeech =
  | 'noun'
  | 'verb'
  | 'adjective'
  | 'adverb'
  | 'pronoun'
  | 'numeral'
  | 'phrase'
  | 'interjection'
  | 'question'
  | 'conjunction'
  | 'letter'
  | 'other';

export interface UzSLModelCompatibility {
  baselineClassIndex?: number;
  minModelVersion?: string;
  modality?: 'dynamic-holistic-32x708' | 'static-handshape' | 'unassigned';
  preprocessing?: string;
}

export interface UzSLEntry {
  id: string;
  uzbek: string;
  latin: string;
  english: string;
  alternativeSpellings?: string[];
  variants?: string[];
  category: string;
  partOfSpeech?: UzSLPartOfSpeech;
  definition?: string;
  usageNotes?: string;
  notes?: string;
  recognitionStatus: UzSLRecognitionStatus;
  source: string;
  verified: boolean;
  verificationStatus?: UzSLVerificationStatus;
  uncertainTranslation?: boolean;
  meanings?: string[];
  synonyms?: string[];
  datasetRefs?: string[];
  modelCompatibility?: UzSLModelCompatibility;
}

export interface UzSLCategoryMeta {
  id: string;
  labelUz: string;
  labelCyrillic: string;
  labelEn: string;
  description: string;
}

export interface UzSLVocabularyStats {
  total: number;
  trained: number;
  validated: number;
  dataReady: number;
  expansionCandidate: number;
  dictionary: number;
  alphabet: number;
  pending: number;
  verified: number;
  categories: number;
}

export interface UzSLDuplicateReport {
  duplicateIds: string[];
  duplicateConceptKeys: Array<{ key: string; ids: string[] }>;
  baselineCollisions: string[];
  isClean: boolean;
}
