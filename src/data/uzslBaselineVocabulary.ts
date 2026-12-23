/** Canonical production baseline, without importing the expanded dictionary. */
import type { UzSLEntry } from '../types/uzslVocabulary';

const RAW_UZSL_50_WORDS: UzSLEntry[] = [
  { id: 'assalomu_alaykum', uzbek: 'Ассалому алайкум', latin: 'Assalomu alaykum', english: 'Hello / Peace be upon you', category: 'greetings', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'bahor', uzbek: 'Баҳор', latin: 'Bahor', english: 'Spring', category: 'seasons', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'birga', uzbek: 'Бирга', latin: 'Birga', english: 'Together', category: 'common', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: "bo'sh", uzbek: 'Бўш', latin: "Bo'sh", english: 'Empty', category: 'adjectives', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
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
  { id: "ko'prik", uzbek: 'Кўприк', latin: "Ko'prik", english: 'Bridge', category: 'places', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'likopcha', uzbek: 'Ликопча', latin: 'Likopcha', english: 'Button', category: 'objects', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'maktab', uzbek: 'Мактаб', latin: 'Maktab', english: 'School', category: 'education', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'mehmonxona', uzbek: 'Меҳмонхона', latin: 'Mehmonxona', english: 'Hotel', category: 'places', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'mehribon', uzbek: 'Меҳрибон', latin: 'Mehribon', english: 'Kind', category: 'adjectives', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'metro', uzbek: 'Метро', latin: 'Metro', english: 'Metro/Subway', category: 'transport', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'musiqa', uzbek: 'Мусиқа', latin: 'Musiqa', english: 'Music', category: 'arts', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: "o'simlik_yog'i", uzbek: 'Ўсимлик ёғи', latin: "O'simlik yog'i", english: 'Vegetable oil', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: "o'ynash", uzbek: 'Ўйнаш', latin: "O'ynash", english: 'To play', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'ochish', uzbek: 'Очиш', latin: 'Ochish', english: 'To open', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'ot', uzbek: 'От', latin: 'Ot', english: 'Horse', category: 'animals', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'ovqat_tayyorlash', uzbek: 'Овқат тайёрлаш', latin: 'Ovqat tayyorlash', english: 'Cooking', category: 'activities', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'oxiri', uzbek: 'Охири', latin: 'Oxiri', english: 'End', category: 'time', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'poezd', uzbek: 'Поезд', latin: 'Poezd', english: 'Train', category: 'transport', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'pomidor', uzbek: 'Помидор', latin: 'Pomidor', english: 'Tomato', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'qidirish', uzbek: 'Қидириш', latin: 'Qidirish', english: 'To search', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'qish', uzbek: 'Қиш', latin: 'Qish', english: 'Winter', category: 'seasons', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: "qo'ziqorin", uzbek: 'Қўзиқорин', latin: "Qo'ziqorin", english: 'Mushroom', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'qor', uzbek: 'Қор', latin: 'Qor', english: 'Snow', category: 'nature', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: "qorong'i", uzbek: 'Қоронғи', latin: "Qorong'i", english: 'Dark', category: 'adjectives', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'quyon', uzbek: 'Қуён', latin: 'Quyon', english: 'Rabbit', category: 'animals', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'restoran', uzbek: 'Ресторан', latin: 'Restoran', english: 'Restaurant', category: 'places', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: "sariyog'", uzbek: 'Сариёғ', latin: "Sariyog'", english: 'Butter', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'shokolad', uzbek: 'Шоколад', latin: 'Shokolad', english: 'Chocolate', category: 'food', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'sovun', uzbek: 'Совун', latin: 'Sovun', english: 'Soap', category: 'hygiene', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'stakan', uzbek: 'Стакан', latin: 'Stakan', english: 'Glass/Cup', category: 'objects', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'televizor', uzbek: 'Телевизор', latin: 'Televizor', english: 'Television', category: 'technology', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'tosh', uzbek: 'Тош', latin: 'Tosh', english: 'Stone', category: 'nature', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'toza', uzbek: 'Тоза', latin: 'Toza', english: 'Clean', category: 'adjectives', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'turish', uzbek: 'Туриш', latin: 'Turish', english: 'To stand', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: "yomg'ir", uzbek: 'Ёмғир', latin: "Yomg'ir", english: 'Rain', category: 'nature', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'yopish', uzbek: 'Ёпиш', latin: 'Yopish', english: 'To close', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
  { id: 'yordam_berish', uzbek: 'Ёрдам бериш', latin: 'Yordam berish', english: 'To help', category: 'verbs', recognitionStatus: 'trained', source: 'uzslr-isolated-dynamic', verified: true },
];

/**
 * Protected 50-Word UzSL Recognition Model Vocabulary
 * Order and IDs match uzsl-service/backend/config.py DEFAULT_SIGNS and uzslInference.ts UZSL_LABELS.
 */
export const UZSL_50_WORDS: UzSLEntry[] = RAW_UZSL_50_WORDS.map((entry, index) => ({
  ...entry,
  verificationStatus: 'baseline_trained',
  usageNotes: 'Production baseline class served by the 50-class UzSL recognition model.',
  modelCompatibility: {
    baselineClassIndex: index,
    minModelVersion: 'baseline-50-v1',
    modality: 'dynamic-holistic-32x708',
    preprocessing: '1662->32x708',
  },
}));

export const BASELINE_50_IDS = new Set<string>(UZSL_50_WORDS.map((entry) => entry.id));
