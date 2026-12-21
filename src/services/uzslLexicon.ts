import type {
  UzSLCategoryMeta,
  UzSLDuplicateReport,
  UzSLEntry,
  UzSLRecognitionStatus,
  UzSLVocabularyStats,
} from '../types/uzslVocabulary';

export const UZSL_CATEGORIES: UzSLCategoryMeta[] = [
  {
    id: 'family',
    labelUz: 'Oila va munosabatlar',
    labelCyrillic: 'Оила ва муносабатлар',
    labelEn: 'Family & Relationships',
    description: 'Family members, kinship terms, and close relationships.',
  },
  {
    id: 'people',
    labelUz: 'Odamlar va kasblar',
    labelCyrillic: 'Одамлар ва касблар',
    labelEn: 'People & Professions',
    description: 'People, social roles, and everyday professions.',
  },
  {
    id: 'food',
    labelUz: 'Oziq-ovqat va ichimliklar',
    labelCyrillic: 'Озиқ-овқат ва ичимликлар',
    labelEn: 'Food & Drinks',
    description: 'Meals, ingredients, fruits, vegetables, and beverages.',
  },
  {
    id: 'animals',
    labelUz: 'Hayvonlar',
    labelCyrillic: 'Ҳайвонлар',
    labelEn: 'Animals',
    description: 'Domestic, wild, and aquatic animals and birds.',
  },
  {
    id: 'nature',
    labelUz: 'Tabiat va atrof-muhit',
    labelCyrillic: 'Табиат ва атроф-муҳит',
    labelEn: 'Nature & Environment',
    description: 'Weather, landscapes, plants, and natural elements.',
  },
  {
    id: 'home',
    labelUz: "Uy va ro'zg'or",
    labelCyrillic: 'Уй ва рўзғор',
    labelEn: 'Home & Household',
    description: 'Rooms, furniture, utensils, and household objects.',
  },
  {
    id: 'education',
    labelUz: "Ta'lim",
    labelCyrillic: 'Таълим',
    labelEn: 'Education',
    description: 'School, university, learning materials, and subjects.',
  },
  {
    id: 'technology',
    labelUz: 'Texnologiya',
    labelCyrillic: 'Технология',
    labelEn: 'Technology',
    description: 'Devices, internet, software, and digital communication.',
  },
  {
    id: 'transport',
    labelUz: 'Transport',
    labelCyrillic: 'Транспорт',
    labelEn: 'Transport',
    description: 'Vehicles, travel, roads, and public transit.',
  },
  {
    id: 'health',
    labelUz: "Sog'liq va tibbiyot",
    labelCyrillic: 'Соғлиқ ва тиббиёт',
    labelEn: 'Health & Medicine',
    description: 'Medical care, symptoms, hygiene, and wellness.',
  },
  {
    id: 'emotions',
    labelUz: "His-tuyg'ular va sifatlar",
    labelCyrillic: 'Ҳис-туйғулар ва сифатлар',
    labelEn: 'Emotions & Qualities',
    description: 'Feelings, personality traits, and descriptive adjectives.',
  },
  {
    id: 'actions',
    labelUz: "Harakatlar va fe'llar",
    labelCyrillic: 'Ҳаракатлар ва феъллар',
    labelEn: 'Actions & Verbs',
    description: 'Common physical, mental, and daily actions.',
  },
  {
    id: 'time',
    labelUz: 'Vaqt va taqvim',
    labelCyrillic: 'Вақт ва тақвим',
    labelEn: 'Time & Calendar',
    description: 'Days, months, seasons, and time expressions.',
  },
  {
    id: 'numbers',
    labelUz: 'Sonlar va miqdor',
    labelCyrillic: 'Сонлар ва миқдор',
    labelEn: 'Numbers & Quantities',
    description: 'Cardinal numbers, ordinals, and measurement concepts.',
  },
  {
    id: 'colors',
    labelUz: 'Ranglar',
    labelCyrillic: 'Ранглар',
    labelEn: 'Colors',
    description: 'Basic and descriptive color terms.',
  },
  {
    id: 'clothing',
    labelUz: 'Kiyim-kechak',
    labelCyrillic: 'Кийим-кечак',
    labelEn: 'Clothing',
    description: 'Garments, footwear, and accessories.',
  },
  {
    id: 'body',
    labelUz: "Tana a'zolari",
    labelCyrillic: 'Тана аъзолари',
    labelEn: 'Body',
    description: 'Parts of the human body.',
  },
  {
    id: 'places',
    labelUz: 'Joylar',
    labelCyrillic: 'Жойлар',
    labelEn: 'Places',
    description: 'Buildings, public spaces, cities, and locations.',
  },
  {
    id: 'communication',
    labelUz: 'Savollar va muloqot',
    labelCyrillic: 'Саволлар ва мулоқот',
    labelEn: 'Questions & Communication',
    description: 'Greetings, polite expressions, pronouns, and question words.',
  },
  {
    id: 'society',
    labelUz: 'Jamiyat va kundalik hayot',
    labelCyrillic: 'Жамият ва кундалик ҳаёт',
    labelEn: 'Society & Everyday Life',
    description: 'Work, law, culture, sports, arts, and civic concepts.',
  },
  {
    id: 'alphabet',
    labelUz: 'Alifbo (ma’lumot)',
    labelCyrillic: 'Алифбо (маълумот)',
    labelEn: 'Alphabet Reference',
    description: 'Fingerspelling reference letters (not trained in the dynamic model).',
  },
];

const CATEGORY_MAP = new Map<string, UzSLCategoryMeta>(
  UZSL_CATEGORIES.map((category) => [category.id, category])
);

const LEGACY_CATEGORY_ALIASES: Record<string, string> = {
  greetings: 'communication',
  polite: 'communication',
  seasons: 'time',
  common: 'society',
  adjectives: 'emotions',
  verbs: 'actions',
  activities: 'actions',
  objects: 'home',
  hygiene: 'health',
  sports: 'society',
  arts: 'society',
  general: 'society',
};

export function resolveCanonicalCategory(category: string): string {
  const normalized = category.trim().toLowerCase();
  if (CATEGORY_MAP.has(normalized)) return normalized;
  return LEGACY_CATEGORY_ALIASES[normalized] || 'society';
}

export function getCategoryMeta(category: string): UzSLCategoryMeta | undefined {
  return CATEGORY_MAP.get(resolveCanonicalCategory(category));
}

const CYRILLIC_TO_LATIN_MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'j',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'x',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  ъ: '',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  ў: "o'",
  қ: 'q',
  ғ: "g'",
  ҳ: 'h',
};

export function cyrillicToLatin(value: string): string {
  let out = '';
  for (const ch of value.toLocaleLowerCase('uz-UZ')) {
    out += CYRILLIC_TO_LATIN_MAP[ch] ?? ch;
  }
  return out;
}

const APOSTROPHE_PATTERN = /[’‘`ʻʼʹ']/g;

export function normalizeUzbekText(value: string): string {
  return value
    .toLocaleLowerCase('uz-UZ')
    .replace(APOSTROPHE_PATTERN, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function toUzbekSearchKey(value: string): string {
  return normalizeUzbekText(cyrillicToLatin(value));
}

export function entryMatchesQuery(entry: UzSLEntry, rawQuery: string): boolean {
  const key = toUzbekSearchKey(rawQuery);
  if (!key) return true;

  const fields = [
    entry.uzbek,
    entry.latin,
    entry.english,
    entry.definition,
    ...(entry.alternativeSpellings || []),
    ...(entry.variants || []),
    ...(entry.synonyms || []),
    ...(entry.meanings || []),
  ];

  return fields.some((field) => field && toUzbekSearchKey(field).includes(key));
}

export interface UzSLSearchFilters {
  category?: string;
  recognitionStatus?: UzSLRecognitionStatus | 'all';
  verified?: boolean;
  partOfSpeech?: string;
  includeLegacyCategoryAliases?: boolean;
}

export function filterVocabulary(
  entries: UzSLEntry[],
  query = '',
  filters?: UzSLSearchFilters
): UzSLEntry[] {
  const hasQuery = Boolean(query && query.trim());
  const statusFilter = filters?.recognitionStatus;
  const categoryFilter = filters?.category && filters.category !== 'all' ? filters.category : undefined;
  const posFilter = filters?.partOfSpeech && filters.partOfSpeech !== 'all' ? filters.partOfSpeech : undefined;

  return entries.filter((entry) => {
    if (hasQuery && !entryMatchesQuery(entry, query)) {
      return false;
    }
    if (statusFilter && statusFilter !== 'all' && entry.recognitionStatus !== statusFilter) {
      return false;
    }
    if (categoryFilter) {
      const canonical = resolveCanonicalCategory(entry.category);
      if (entry.category !== categoryFilter && canonical !== categoryFilter) {
        return false;
      }
    }
    if (posFilter && entry.partOfSpeech !== posFilter) {
      return false;
    }
    if (filters?.verified !== undefined && entry.verified !== filters.verified) {
      return false;
    }
    return true;
  });
}

export interface UzSLPaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export function paginateVocabulary<T>(
  items: T[],
  page = 1,
  pageSize = 36
): UzSLPaginatedResult<T> {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
  const safePage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  const start = (safePage - 1) * safePageSize;
  return {
    items: items.slice(start, start + safePageSize),
    page: safePage,
    pageSize: safePageSize,
    totalItems,
    totalPages,
  };
}

export function computeVocabularyStats(entries: UzSLEntry[]): UzSLVocabularyStats {
  const categories = new Set<string>();
  let trained = 0;
  let validated = 0;
  let dataReady = 0;
  let expansionCandidate = 0;
  let dictionary = 0;
  let alphabet = 0;
  let pending = 0;
  let verified = 0;

  for (const entry of entries) {
    categories.add(resolveCanonicalCategory(entry.category));
    if (entry.verified) verified += 1;
    switch (entry.recognitionStatus) {
      case 'trained':
        trained += 1;
        break;
      case 'validated':
        validated += 1;
        break;
      case 'data_ready':
        dataReady += 1;
        break;
      case 'expansion_candidate':
        expansionCandidate += 1;
        break;
      case 'dictionary':
        dictionary += 1;
        break;
      case 'alphabet':
        alphabet += 1;
        break;
      case 'pending':
        pending += 1;
        break;
    }
  }

  return {
    total: entries.length,
    trained,
    validated,
    dataReady,
    expansionCandidate,
    dictionary,
    alphabet,
    pending,
    verified,
    categories: categories.size,
  };
}

export function detectVocabularyDuplicates(
  entries: UzSLEntry[],
  baselineIds: ReadonlySet<string> = new Set()
): UzSLDuplicateReport {
  const idCounts = new Map<string, number>();
  const conceptKeys = new Map<string, string[]>();
  const baselineCollisions: string[] = [];

  for (const entry of entries) {
    idCounts.set(entry.id, (idCounts.get(entry.id) || 0) + 1);
    const canonicalLatin = entry.latin
      .toLocaleLowerCase('uz-UZ')
      .replace(/[’‘`ʻʼʹ]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
    const key = `${canonicalLatin}::${resolveCanonicalCategory(entry.category)}`;
    const list = conceptKeys.get(key) || [];
    list.push(entry.id);
    conceptKeys.set(key, list);

    if (entry.recognitionStatus !== 'trained' && baselineIds.has(entry.id)) {
      baselineCollisions.push(entry.id);
    }
  }

  const duplicateIds = [...idCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => id);

  const duplicateConceptKeys = [...conceptKeys.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([key, ids]) => ({ key, ids }));

  return {
    duplicateIds,
    duplicateConceptKeys,
    baselineCollisions,
    isClean:
      duplicateIds.length === 0 &&
      duplicateConceptKeys.length === 0 &&
      baselineCollisions.length === 0,
  };
}

const VALID_RECOGNITION_STATUSES = new Set<UzSLRecognitionStatus>([
  'trained',
  'validated',
  'data_ready',
  'expansion_candidate',
  'dictionary',
  'alphabet',
  'pending',
]);

export function validateVocabularyArray(value: unknown): string[] {
  const errors: string[] = [];
  if (!Array.isArray(value)) return ['Vocabulary payload must be an array'];
  const seenIds = new Set<string>();

  value.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      errors.push(`entries[${index}] must be an object`);
      return;
    }
    const entry = item as Partial<UzSLEntry>;
    if (!entry.id?.trim()) errors.push(`entries[${index}].id is required`);
    else if (seenIds.has(entry.id)) errors.push(`Duplicate id in vocabulary: ${entry.id}`);
    else seenIds.add(entry.id);

    if (!entry.uzbek?.trim()) errors.push(`entries[${index}].uzbek is required`);
    if (!entry.latin?.trim()) errors.push(`entries[${index}].latin is required`);
    if (typeof entry.english !== 'string') errors.push(`entries[${index}].english must be a string`);
    if (!entry.category?.trim()) errors.push(`entries[${index}].category is required`);
    if (!entry.recognitionStatus || !VALID_RECOGNITION_STATUSES.has(entry.recognitionStatus)) {
      errors.push(`entries[${index}].recognitionStatus is invalid`);
    }
    if (typeof entry.verified !== 'boolean') {
      errors.push(`entries[${index}].verified must be a boolean`);
    }
  });

  return errors;
}
