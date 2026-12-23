/**
 * Comprehensive Uzbek Sign Language Vocabulary & Expansion Architecture
 *
 * Protected Production Baseline: 50 trained classes (uzslr-isolated-dynamic)
 * Alphabet Reference: 28 Uzbek letters (unlicensed static image reference, not trained)
 * Expanded Lexicon: 1,300+ categorized Uzbek lexical concepts (dictionary & expansion candidates)
 *
 * IMPORTANT: A dictionary or expansion-candidate word is NOT a validated UzSL sign
 * and is NOT recognized by the production 50-class model.
 */

import expandedLexiconJson from './uzslExpandedLexicon.json';
import { UZSL_50_WORDS } from './uzslBaselineVocabulary';
import {
  UZSL_CATEGORIES,
  computeVocabularyStats,
  cyrillicToLatin,
  detectVocabularyDuplicates,
  entryMatchesQuery,
  filterVocabulary,
  getCategoryMeta,
  normalizeUzbekText,
  paginateVocabulary,
  resolveCanonicalCategory,
  toUzbekSearchKey,
  type UzSLSearchFilters,
} from '../services/uzslLexicon';
import type {
  UzSLCategoryMeta,
  UzSLDuplicateReport,
  UzSLEntry,
  UzSLPartOfSpeech,
  UzSLRecognitionStatus,
  UzSLVerificationStatus,
  UzSLVocabularyStats,
} from '../types/uzslVocabulary';

export type {
  UzSLCategoryMeta,
  UzSLDuplicateReport,
  UzSLEntry,
  UzSLPartOfSpeech,
  UzSLRecognitionStatus,
  UzSLSearchFilters,
  UzSLVerificationStatus,
  UzSLVocabularyStats,
};

export {
  UZSL_CATEGORIES,
  computeVocabularyStats,
  cyrillicToLatin,
  detectVocabularyDuplicates,
  entryMatchesQuery,
  filterVocabulary,
  getCategoryMeta,
  normalizeUzbekText,
  paginateVocabulary,
  resolveCanonicalCategory,
  toUzbekSearchKey,
};

export { UZSL_50_WORDS, BASELINE_50_IDS } from './uzslBaselineVocabulary';

/**
 * 28-Letter Uzbek Alphabet (Fingerspelling)
 * Reference only: the public image repository has no explicit reuse license.
 * Status: Not approved for training and not served by a recognizer.
 */
export const UZBEK_ALPHABET: UzSLEntry[] = [
  { id: 'letter_a', uzbek: 'А', latin: 'A', english: 'Letter A', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_b', uzbek: 'Б', latin: 'B', english: 'Letter B', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_c', uzbek: 'Ц', latin: 'C', english: 'Letter C', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_d', uzbek: 'Д', latin: 'D', english: 'Letter D', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_e', uzbek: 'Е', latin: 'E', english: 'Letter E', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_f', uzbek: 'Ф', latin: 'F', english: 'Letter F', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_g', uzbek: 'Г', latin: 'G', english: 'Letter G', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_h', uzbek: 'Ҳ', latin: 'H', english: 'Letter H', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_i', uzbek: 'И', latin: 'I', english: 'Letter I', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_j', uzbek: 'Ж', latin: 'J', english: 'Letter J', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_k', uzbek: 'К', latin: 'K', english: 'Letter K', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_l', uzbek: 'Л', latin: 'L', english: 'Letter L', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_m', uzbek: 'М', latin: 'M', english: 'Letter M', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_n', uzbek: 'Н', latin: 'N', english: 'Letter N', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_o', uzbek: 'О', latin: 'O', english: 'Letter O', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_p', uzbek: 'П', latin: 'P', english: 'Letter P', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_q', uzbek: 'Қ', latin: 'Q', english: 'Letter Q', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_r', uzbek: 'Р', latin: 'R', english: 'Letter R', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_s', uzbek: 'С', latin: 'S', english: 'Letter S', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_t', uzbek: 'Т', latin: 'T', english: 'Letter T', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_u', uzbek: 'У', latin: 'U', english: 'Letter U', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_v', uzbek: 'В', latin: 'V', english: 'Letter V', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_w', uzbek: 'В', latin: 'W', english: 'Letter W', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_x', uzbek: 'Х', latin: 'X', english: 'Letter X', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_y', uzbek: 'Й', latin: 'Y', english: 'Letter Y', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_z', uzbek: 'З', latin: 'Z', english: 'Letter Z', category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified' },
  { id: 'letter_gprime', uzbek: 'Ғ', latin: "G'", english: "Letter G'", category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified', notes: 'Uzbek-specific letter' },
  { id: 'letter_oprime', uzbek: 'Ў', latin: "O'", english: "Letter O'", category: 'alphabet', partOfSpeech: 'letter', recognitionStatus: 'alphabet', source: 'unlicensed-static-image-reference', verified: false, verificationStatus: 'unverified', notes: 'Uzbek-specific letter' },
];

/**
 * Curated Expanded Lexical Database (1,300+ categorized concepts)
 * Status: 'expansion_candidate' or 'dictionary' - NOT trained for recognition.
 */
export const UZSL_EXPANDED_LEXICON: UzSLEntry[] = expandedLexiconJson as UzSLEntry[];

/**
 * Complete curated vocabulary database
 */
export const COMPLETE_VOCABULARY: UzSLEntry[] = [
  ...UZSL_50_WORDS,
  ...UZBEK_ALPHABET,
  ...UZSL_EXPANDED_LEXICON,
];

/**
 * Get vocabulary statistics
 */
export function getVocabularyStats(entries: UzSLEntry[] = COMPLETE_VOCABULARY): UzSLVocabularyStats {
  return computeVocabularyStats(entries);
}

/**
 * Search vocabulary with Cyrillic/Latin normalization and apostrophe folding
 */
export function searchVocabulary(
  query: string,
  filters?: UzSLSearchFilters,
  entries: UzSLEntry[] = COMPLETE_VOCABULARY
): UzSLEntry[] {
  return filterVocabulary(entries, query, filters);
}
