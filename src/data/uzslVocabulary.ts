/**
 * Comprehensive Uzbek Sign Language Vocabulary Database
 * Sources: Existing 50-word model, alphabet dataset, public dictionaries
 */

export interface UzSLEntry {
  id: string;
  uzbek: string;
  latin: string;
  english: string;
  category: string;
  recognitionStatus: 'trained' | 'alphabet' | 'dictionary' | 'pending';
  source: string;
  verified: boolean;
  variants?: string[];
  notes?: string;
}

/**
 * 50-Word UzSL Recognition Model Vocabulary
 * Source: uzslr-isolated-dynamic checkpoint
 * Status: Trained and working
 */
export const UZSL_50_WORDS: UzSLEntry[] = [
  { id: 'assalomu_alaykum', uzbek: 'Ассалому алайкум', latin: 'Assalomu alaykum', english: 'Hello / Peace be upon you', category: 'greetings', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'bahor', uzbek: 'Баҳор', latin: 'Bahor', english: 'Spring', category: 'seasons', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'birga', uzbek: 'Бирга', latin: 'Birga', english: 'Together', category: 'common', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'bosh', uzbek: 'Бўш', latin: "Bo'sh", english: 'Empty', category: 'adjectives', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'bosh_kiyim', uzbek: 'Бош киим', latin: 'Bosh kiyim', english: 'Headwear', category: 'clothing', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'boshlanishi', uzbek: 'Бошланиши', latin: 'Boshlanishi', english: 'Beginning', category: 'time', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'bozor', uzbek: 'Бозор', latin: 'Bozor', english: 'Market', category: 'places', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'eshik', uzbek: 'Эшик', latin: 'Eshik', english: 'Door', category: 'objects', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'futbol', uzbek: 'Футбол', latin: 'Futbol', english: 'Football', category: 'sports', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'iltimos', uzbek: 'Илтимос', latin: 'Iltimos', english: 'Please', category: 'polite', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'internet', uzbek: 'Интернет', latin: 'Internet', english: 'Internet', category: 'technology', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'javob', uzbek: 'Жавоб', latin: 'Javob', english: 'Answer', category: 'communication', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'jismoniy_tarbiya', uzbek: 'Жисмоний тарбия', latin: 'Jismoniy tarbiya', english: 'Physical education', category: 'education', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'karam', uzbek: 'Карам', latin: 'Karam', english: 'Cabbage', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'kartoshka', uzbek: 'Картошка', latin: 'Kartoshka', english: 'Potato', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'kichik', uzbek: 'Кичик', latin: 'Kichik', english: 'Small', category: 'adjectives', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'kitob', uzbek: 'Китоб', latin: 'Kitob', english: 'Book', category: 'education', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'koprik', uzbek: 'Кўприк', latin: "Ko'prik", english: 'Bridge', category: 'places', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'likopcha', uzbek: 'Ликопча', latin: 'Likopcha', english: 'Button', category: 'objects', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'maktab', uzbek: 'Мактаб', latin: 'Maktab', english: 'School', category: 'education', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'mehmonxona', uzbek: 'Меҳмонхона', latin: 'Mehmonxona', english: 'Hotel', category: 'places', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'mehribon', uzbek: 'Меҳрибон', latin: 'Mehribon', english: 'Kind', category: 'adjectives', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'metro', uzbek: 'Метро', latin: 'Metro', english: 'Metro/Subway', category: 'transport', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'musiqa', uzbek: 'Мусиқа', latin: 'Musiqa', english: 'Music', category: 'arts', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'osimlik_yogi', uzbek: 'Ўсимлик ёғи', latin: "O'simlik yog'i", english: 'Vegetable oil', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'oynash', uzbek: 'Ўйнаш', latin: "O'ynash", english: 'To play', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'ochish', uzbek: 'Очиш', latin: 'Ochish', english: 'To open', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'ot', uzbek: 'От', latin: 'Ot', english: 'Horse', category: 'animals', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'ovqat_tayyorlash', uzbek: 'Овқат тайёрлаш', latin: 'Ovqat tayyorlash', english: 'Cooking', category: 'activities', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'oxiri', uzbek: 'Охири', latin: 'Oxiri', english: 'End', category: 'time', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'poezd', uzbek: 'Поезд', latin: 'Poezd', english: 'Train', category: 'transport', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'pomidor', uzbek: 'Помидор', latin: 'Pomidor', english: 'Tomato', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'qidirish', uzbek: 'Қидириш', latin: 'Qidirish', english: 'To search', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'qish', uzbek: 'Қиш', latin: 'Qish', english: 'Winter', category: 'seasons', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'qoziqorin', uzbek: 'Қўзиқорин', latin: "Qo'ziqorin", english: 'Mushroom', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'qor', uzbek: 'Қор', latin: 'Qor', english: 'Snow', category: 'nature', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'qorongi', uzbek: 'Қоронғи', latin: "Qorong'i", english: 'Dark', category: 'adjectives', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'quyon', uzbek: 'Қуён', latin: 'Quyon', english: 'Rabbit', category: 'animals', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'restoran', uzbek: 'Ресторан', latin: 'Restoran', english: 'Restaurant', category: 'places', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'sariyog', uzbek: 'Сариёғ', latin: "Sariyog'", english: 'Butter', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'shokolad', uzbek: 'Шоколад', latin: 'Shokolad', english: 'Chocolate', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'sovun', uzbek: 'Совун', latin: 'Sovun', english: 'Soap', category: 'hygiene', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'stakan', uzbek: 'Стакан', latin: 'Stakan', english: 'Glass/Cup', category: 'objects', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'televizor', uzbek: 'Телевизор', latin: 'Televizor', english: 'Television', category: 'technology', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'tosh', uzbek: 'Тош', latin: 'Tosh', english: 'Stone', category: 'nature', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'toza', uzbek: 'Тоза', latin: 'Toza', english: 'Clean', category: 'adjectives', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'turish', uzbek: 'Туриш', latin: 'Turish', english: 'To stand', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'yomgir', uzbek: 'Ёмғир', latin: "Yomg'ir", english: 'Rain', category: 'nature', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'yopish', uzbek: 'Ёпиш', latin: 'Yopish', english: 'To close', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'yordam_berish', uzbek: 'Ёрдам бериш', latin: 'Yordam berish', english: 'To help', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
];

/**
 * 28-Letter Uzbek Alphabet (Fingerspelling)
 * Source: uzbek-sign-language GitHub dataset
 * Status: Dataset exists, model conversion pending
 */
export const UZBEK_ALPHABET: UzSLEntry[] = [
  { id: 'letter_a', uzbek: 'А', latin: 'A', english: 'A', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_b', uzbek: 'Б', latin: 'B', english: 'B', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_c', uzbek: 'Ц', latin: 'C', english: 'C', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_d', uzbek: 'Д', latin: 'D', english: 'D', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_e', uzbek: 'Е', latin: 'E', english: 'E', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_f', uzbek: 'Ф', latin: 'F', english: 'F', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_g', uzbek: 'Г', latin: 'G', english: 'G', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_h', uzbek: 'Ҳ', latin: 'H', english: 'H', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_i', uzbek: 'И', latin: 'I', english: 'I', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_j', uzbek: 'Ж', latin: 'J', english: 'J', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_k', uzbek: 'К', latin: 'K', english: 'K', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_l', uzbek: 'Л', latin: 'L', english: 'L', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_m', uzbek: 'М', latin: 'M', english: 'M', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_n', uzbek: 'Н', latin: 'N', english: 'N', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_o', uzbek: 'О', latin: 'O', english: 'O', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_p', uzbek: 'П', latin: 'P', english: 'P', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_q', uzbek: 'Қ', latin: 'Q', english: 'Q', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_r', uzbek: 'Р', latin: 'R', english: 'R', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_s', uzbek: 'С', latin: 'S', english: 'S', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_t', uzbek: 'Т', latin: 'T', english: 'T', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_u', uzbek: 'У', latin: 'U', english: 'U', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_v', uzbek: 'В', latin: 'V', english: 'V', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_w', uzbek: 'В', latin: 'W', english: 'W', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_x', uzbek: 'Х', latin: 'X', english: 'X', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_y', uzbek: 'Й', latin: 'Y', english: 'Y', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_z', uzbek: 'З', latin: 'Z', english: 'Z', category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true },
  { id: 'letter_gprime', uzbek: 'Ғ', latin: "G'", english: "G'", category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true, notes: 'Uzbek-specific letter' },
  { id: 'letter_oprime', uzbek: 'Ў', latin: "O'", english: "O'", category: 'alphabet', recognitionStatus: 'alphabet', source: 'uzbek-sign-language-dataset', verified: true, notes: 'Uzbek-specific letter' },
];

/**
 * Extended Dictionary Entries
 * Source: Common Uzbek vocabulary, public dictionaries
 * Status: Dictionary only - NOT trained for recognition
 */
export const EXTENDED_DICTIONARY: UzSLEntry[] = [
  // Numbers
  { id: 'bir', uzbek: 'Бир', latin: 'Bir', english: 'One', category: 'numbers', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },
  { id: 'ikki', uzbek: 'Икки', latin: 'Ikki', english: 'Two', category: 'numbers', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },
  { id: 'uch', uzbek: 'Уч', latin: 'Uch', english: 'Three', category: 'numbers', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },

  // Family
  { id: 'ona', uzbek: 'Она', latin: 'Ona', english: 'Mother', category: 'family', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },
  { id: 'ota', uzbek: 'Ота', latin: 'Ota', english: 'Father', category: 'family', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },
  { id: 'aka', uzbek: 'Ака', latin: 'Aka', english: 'Older brother', category: 'family', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },

  // Colors
  { id: 'oq', uzbek: 'Oқ', latin: 'Oq', english: 'White', category: 'colors', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },
  { id: 'qora', uzbek: 'Қора', latin: 'Qora', english: 'Black', category: 'colors', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },
  { id: 'qizil', uzbek: 'Қизил', latin: 'Qizil', english: 'Red', category: 'colors', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },

  // Basic verbs
  { id: 'kelmoq', uzbek: 'Келмоқ', latin: 'Kelmoq', english: 'To come', category: 'verbs', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },
  { id: 'bormoq', uzbek: 'Бормоқ', latin: 'Bormoq', english: 'To go', category: 'verbs', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },

  // Greetings
  { id: 'rahmat', uzbek: 'Раҳмат', latin: 'Rahmat', english: 'Thank you', category: 'greetings', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },
  { id: 'xayr', uzbek: 'Хайр', latin: 'Xayr', english: 'Goodbye', category: 'greetings', recognitionStatus: 'dictionary', source: 'common-vocabulary', verified: false },
];

/**
 * Complete vocabulary database
 */
export const COMPLETE_VOCABULARY = [
  ...UZSL_50_WORDS,
  ...UZBEK_ALPHABET,
  ...EXTENDED_DICTIONARY,
];

/**
 * Get vocabulary statistics
 */
export function getVocabularyStats() {
  const trained = COMPLETE_VOCABULARY.filter(v => v.recognitionStatus === 'trained').length;
  const alphabet = COMPLETE_VOCABULARY.filter(v => v.recognitionStatus === 'alphabet').length;
  const dictionary = COMPLETE_VOCABULARY.filter(v => v.recognitionStatus === 'dictionary').length;

  return {
    total: COMPLETE_VOCABULARY.length,
    trained,
    alphabet,
    dictionary,
    verified: COMPLETE_VOCABULARY.filter(v => v.verified).length,
  };
}

/**
 * Search vocabulary
 */
export function searchVocabulary(query: string, filters?: {
  category?: string;
  recognitionStatus?: string;
  verified?: boolean;
}) {
  let results = COMPLETE_VOCABULARY;

  if (query) {
    const q = query.toLowerCase();
    results = results.filter(v =>
      v.uzbek.toLowerCase().includes(q) ||
      v.latin.toLowerCase().includes(q) ||
      v.english.toLowerCase().includes(q)
    );
  }

  if (filters?.category) {
    results = results.filter(v => v.category === filters.category);
  }

  if (filters?.recognitionStatus) {
    results = results.filter(v => v.recognitionStatus === filters.recognitionStatus);
  }

  if (filters?.verified !== undefined) {
    results = results.filter(v => v.verified === filters.verified);
  }

  return results;
}
