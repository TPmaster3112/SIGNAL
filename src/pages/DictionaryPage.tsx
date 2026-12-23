import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { WordDialog } from '../components/WordDialog';
import { uniqueLabelIndex, wordTargets } from '../services/uzslWordActions';
import baseline from '../data/uzslBaseline.json';
import research from '../data/uzslResearch.json';
import {
  COMPLETE_VOCABULARY,
  UZSL_50_WORDS,
  UZSL_CATEGORIES,
  computeVocabularyStats,
  filterVocabulary,
  getCategoryMeta,
  normalizeUzbekText,
  paginateVocabulary,
  resolveCanonicalCategory,
  type UzSLEntry,
  type UzSLRecognitionStatus,
} from '../data/uzslVocabulary';

const PAGE_SIZE = 36;
const researchIndex = uniqueLabelIndex(research.labels);

function PracticeLinks({ word }: { word: UzSLEntry }) {
  const targets = wordTargets(word, baseline.labels, researchIndex);
  return <section className="mt-4 space-y-3 rounded-xl border border-white/15 p-3 text-sm" aria-label="Imoni sinash">
    {targets.baseline !== null && <Link className="block font-semibold text-green-300 underline"
      to={'/uzsl-clip?target=' + encodeURIComponent(targets.baseline)}>
      Asosiy modelda tekshirish · 50 ta imo
    </Link>}
    {targets.research !== null && <div>
      <Link className="block font-semibold text-amber-200 underline" to={'/uzsl-research?target=' + targets.research}>
        Tajriba · {research.labels[targets.research]} so‘zini sinash
      </Link>
      <p className="mt-1 text-white/70">Faqat yozilishi mos keldi. Imo va ma’no mosligi tasdiqlanmagan.</p>
    </div>}
    <div>
      <Link className="block font-semibold text-green-300 underline" to="/my-signs?language=uzsl"
        state={{ dictionaryWord: { latin: word.latin, uzbek: word.uzbek } }}>
        Shaxsiy UzSL lug‘atimga qo‘shish
      </Link>
      <p className="mt-1 text-white/70">Misollarni o‘zingiz yozasiz. Ular shu qurilmada qoladi.</p>
    </div>
  </section>;
}

type StatusFilter = UzSLRecognitionStatus | 'all';

const STATUS_META: Record<
  UzSLRecognitionStatus,
  { label: string; shortLabel: string; badgeClass: string; description: string }
> = {
  trained: {
    label: 'Modelda bor (50)',
    shortLabel: 'Modelda bor',
    badgeClass: 'border-green-400/40 bg-green-500/15 text-green-300',
    description: 'Ishlab chiqarishdagi 50 klassli UzSL modelida o‘qitilgan.',
  },
  validated: {
    label: 'Tasdiqlangan',
    shortLabel: 'Tasdiqlangan',
    badgeClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
    description: 'Lingvistik, imo-ishora va texnik tekshiruvdan o‘tgan.',
  },
  data_ready: {
    label: 'Ma’lumot tayyor',
    shortLabel: 'Ma’lumot tayyor',
    badgeClass: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300',
    description: 'Ruxsat etilgan va belgilangan landmark ma’lumotlari mavjud.',
  },
  expansion_candidate: {
    label: 'Kengaytirish nomzodi',
    shortLabel: 'Nomzod',
    badgeClass: 'border-amber-400/35 bg-amber-500/15 text-amber-300',
    description: 'UzSL lingvistik va imo-ishora tekshiruvini kutayotgan tushuncha.',
  },
  dictionary: {
    label: 'Faqat lug‘at',
    shortLabel: 'Lug‘at',
    badgeClass: 'border-white/15 bg-white/10 text-white/65',
    description: 'Qidiruv va ma’lumot uchun lug‘at yozuvi; modelda o‘qitilmagan.',
  },
  alphabet: {
    label: 'Alifbo (ma’lumot)',
    shortLabel: 'Alifbo',
    badgeClass: 'border-sky-400/35 bg-sky-500/15 text-sky-300',
    description: 'Daktil alifbo ma’lumotnomasi; dinamik modelda o‘qitilmagan.',
  },
  pending: {
    label: 'Kutilmoqda',
    shortLabel: 'Kutilmoqda',
    badgeClass: 'border-white/15 bg-white/10 text-white/55',
    description: 'Tekshiruv kutilmoqda.',
  },
};

export function DictionaryPage() {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [params, setParams] = useSearchParams();
  const resultOpener = useRef<HTMLButtonElement | null>(null);
  const searchField = useRef<HTMLInputElement | null>(null);
  const dialogWasOpen = useRef(false);
  const setSelectedEntry = (word: UzSLEntry | null) => {
    const next = new URLSearchParams(params);
    if (word) next.set('word', word.id);
    else next.delete('word');
    setParams(next, { replace: true });
  };
  const [archiveWords, setArchiveWords] = useState<UzSLEntry[] | null>(null);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState(false);

  const allEntries = useMemo(() => {
    if (!archiveWords) return COMPLETE_VOCABULARY;
    const existingKeys = new Set(
      COMPLETE_VOCABULARY.flatMap((entry) => [
        normalizeUzbekText(entry.latin),
        normalizeUzbekText(entry.uzbek),
      ])
    );
    const extra = archiveWords.filter(
      (entry) =>
        !existingKeys.has(normalizeUzbekText(entry.latin)) &&
        !existingKeys.has(normalizeUzbekText(entry.uzbek))
    );
    return [...COMPLETE_VOCABULARY, ...extra];
  }, [archiveWords]);

  const wordId = params.get('word');
  const selectedEntry = wordId ? allEntries.find(entry => entry.id === wordId) : null;
  useEffect(() => {
    if (selectedEntry) {
      dialogWasOpen.current = true;
      return;
    }
    if (!dialogWasOpen.current) return;
    dialogWasOpen.current = false;
    // React removes the native dialog before its passive cleanup, so the
    // browser can leave focus on body. Restore the actual opener after close.
    const opener = resultOpener.current;
    resultOpener.current = null;
    const target = opener?.isConnected ? opener : searchField.current;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, [selectedEntry]);

  const stats = useMemo(() => computeVocabularyStats(allEntries), [allEntries]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of allEntries) {
      const canonical = resolveCanonicalCategory(entry.category);
      counts.set(canonical, (counts.get(canonical) || 0) + 1);
    }
    return counts;
  }, [allEntries]);

  const filtered = useMemo(
    () =>
      filterVocabulary(allEntries, query, {
        recognitionStatus: statusFilter,
        category: categoryFilter,
      }),
    [allEntries, query, statusFilter, categoryFilter]
  );

  const paginated = useMemo(
    () => paginateVocabulary(filtered, page, PAGE_SIZE),
    [filtered, page]
  );

  const handleLoadArchive = async () => {
    if (archiveWords || archiveLoading) return;
    setArchiveLoading(true);
    setArchiveError(false);
    try {
      const mod = await import('../data/uzbek-dictionary.json');
      setArchiveWords(mod.default as UzSLEntry[]);
    } catch {
      setArchiveError(true);
    } finally {
      setArchiveLoading(false);
    }
  };

  const changeQuery = (value: string) => {
    setQuery(value);
    setPage(1);
  };

  const changeStatus = (value: StatusFilter) => {
    setStatusFilter(value);
    setPage(1);
  };

  const changeCategory = (value: string) => {
    setCategoryFilter(value);
    setPage(1);
  };

  return (
    <section className="space-y-8">
      <header className="space-y-3">
        <div className="text-xs tracking-[0.3em] uppercase text-green-400">
          SIGNAL / UZSL LEXICON &amp; EXPANSION
        </div>
        <h1 className="text-4xl md:text-6xl font-semibold text-white">
          UzSL <span className="text-green-400">Lug‘at</span>
        </h1>
        <p className="max-w-3xl text-white/60">
          O‘zbek imo-ishora tili (UzSL) leksik bazasi va kengaytirish katalogi.
          <strong className="font-medium text-white/85">
            {' '}Lug‘atda so‘zning mavjudligi uning model tomonidan tanilishini anglatmaydi:
          </strong>{' '}
          hozircha faqat <span className="text-green-300">{UZSL_50_WORDS.length} ta</span>{' '}
          asosiy klass ishlab chiqarish modelida o‘qitilgan.
        </p>
      </header>
      {wordId && !selectedEntry && <div className="flex flex-wrap gap-3 text-sm" role="status">
        {!archiveWords && /^uzdict_\d{5}$/.test(wordId) ?
          <button className="text-green-300 underline" disabled={archiveLoading} onClick={handleLoadArchive}>
            {archiveLoading ? 'Yuklanmoqda...' : 'So‘zni ko‘rish uchun arxivni yuklash'}
          </button> : <p>Bu so‘z lug‘atda topilmadi.</p>}
        <button className="underline" onClick={() => setSelectedEntry(null)}>Yopish</button>
      </div>}
      {archiveError && <p className="text-amber-200" role="alert">Arxiv yuklanmadi. Ulanishni tekshirib qayta urinib ko‘ring.</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="text-2xl md:text-3xl font-semibold text-white">
            {stats.total.toLocaleString('uz-UZ')}
          </div>
          <div className="mt-1 text-xs text-white/50">Jami tushunchalar</div>
        </div>
        <div className="rounded-2xl border border-green-500/25 bg-green-500/[0.07] p-4">
          <div className="text-2xl md:text-3xl font-semibold text-green-300">
            {stats.trained}
          </div>
          <div className="mt-1 text-xs text-white/55">Model klasslari</div>
        </div>
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
          <div className="text-2xl md:text-3xl font-semibold text-amber-300">
            {stats.expansionCandidate.toLocaleString('uz-UZ')}
          </div>
          <div className="mt-1 text-xs text-white/55">Kengaytirish nomzodi</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="text-2xl md:text-3xl font-semibold text-white">
            {stats.categories}
          </div>
          <div className="mt-1 text-xs text-white/50">Semantik kategoriya</div>
        </div>
        <div className="col-span-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4 md:col-span-1">
          <div className="text-2xl md:text-3xl font-semibold text-white">
            {filtered.length.toLocaleString('uz-UZ')}
          </div>
          <div className="mt-1 text-xs text-white/50">Qidiruv natijalari</div>
        </div>
      </div>

      <div className="space-y-4">
        <input
          ref={searchField}
          type="search"
          value={query}
          onChange={(event) => changeQuery(event.target.value)}
          placeholder="So‘z qidirish: кириллча, lotincha, inglizcha yoki ta’rif..."
          aria-label="Lug‘atdan so‘z qidirish"
          className="w-full rounded-2xl border border-white/10 bg-white/[0.05] px-5 py-4 text-white placeholder:text-white/35 outline-none focus:border-green-400/60"
        />

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { value: 'all', label: `Hammasi (${stats.total})` },
              { value: 'trained', label: `Modelda bor (${stats.trained})` },
              { value: 'expansion_candidate', label: `Kengaytirish nomzodi (${stats.expansionCandidate})` },
              { value: 'dictionary', label: `Faqat lug‘at (${stats.dictionary})` },
              { value: 'alphabet', label: `Alifbo (${stats.alphabet})` },
              ...(stats.dataReady > 0 ? [{ value: 'data_ready' as StatusFilter, label: `Ma’lumot tayyor (${stats.dataReady})` }] : []),
              ...(stats.validated > 0 ? [{ value: 'validated' as StatusFilter, label: `Tasdiqlangan (${stats.validated})` }] : []),
            ] as Array<{ value: StatusFilter; label: string }>
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => changeStatus(option.value)}
              className={`rounded-full border px-4 py-2 text-xs md:text-sm transition ${
                statusFilter === option.value
                  ? 'border-green-400/50 bg-green-500/15 text-green-300'
                  : 'border-white/10 text-white/60 hover:bg-white/10'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => changeCategory('all')}
            className={`rounded-xl border px-3 py-1.5 text-xs transition ${
              categoryFilter === 'all'
                ? 'border-green-400/50 bg-green-500/15 text-green-300'
                : 'border-white/10 text-white/55 hover:bg-white/10'
            }`}
          >
            Barcha kategoriyalar
          </button>
          {UZSL_CATEGORIES.map((category) => {
            const count = categoryCounts.get(category.id) || 0;
            if (count === 0) return null;
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => changeCategory(category.id)}
                className={`rounded-xl border px-3 py-1.5 text-xs transition ${
                  categoryFilter === category.id
                    ? 'border-green-400/50 bg-green-500/15 text-green-300'
                    : 'border-white/10 text-white/55 hover:bg-white/10'
                }`}
              >
                {category.labelUz} ({count})
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-2.5 md:grid-cols-2">
        {paginated.items.map((word) => {
          const status = STATUS_META[word.recognitionStatus] || STATUS_META.dictionary;
          const catMeta = getCategoryMeta(word.category);
          return (
            <button
              key={word.id}
              type="button"
              onClick={event => {
                resultOpener.current = event.currentTarget;
                setSelectedEntry(word);
              }}
              className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-4 text-left transition hover:border-green-400/35 hover:bg-white/[0.04]"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-medium text-white">{word.uzbek}</span>
                  <span className="text-sm text-white/55">{word.latin}</span>
                </div>
                {word.english && (
                  <div className="text-xs text-white/45">{word.english}</div>
                )}
                <div className="flex flex-wrap gap-2 pt-0.5 text-[11px] text-white/40">
                  <span>{catMeta ? catMeta.labelUz : word.category}</span>
                  {word.partOfSpeech && <span>• {word.partOfSpeech}</span>}
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] ${status.badgeClass}`}
              >
                {status.shortLabel}
              </span>
            </button>
          );
        })}

        {paginated.items.length === 0 && (
          <div className="md:col-span-2 rounded-2xl border border-white/10 p-10 text-center text-white/45">
            Bu so‘z yoki filtr bo‘yicha natija topilmadi.
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={paginated.page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white disabled:opacity-30"
        >
          ← Oldingi
        </button>
        <span className="text-sm text-white/50">
          Sahifa {paginated.page} / {paginated.totalPages} ({paginated.totalItems.toLocaleString('uz-UZ')} ta natija)
        </span>
        <button
          type="button"
          disabled={paginated.page >= paginated.totalPages}
          onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
          className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white disabled:opacity-30"
        >
          Keyingi →
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
        <p className="max-w-2xl text-xs leading-relaxed text-white/45">
          Asosiy katalogda {COMPLETE_VOCABULARY.length.toLocaleString('uz-UZ')} ta tartiblangan
          tushuncha mavjud. Qo‘shimcha 31 988 ta xom o‘zbekcha so‘z arxivini (manba:
          kaharjan/uzb-dict-words, GPL-3.0) alohida yuklash mumkin.
        </p>
        {!archiveWords && (
          <button
            type="button"
            onClick={handleLoadArchive}
            disabled={archiveLoading}
            className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs text-white/80 hover:bg-white/10 disabled:opacity-40"
          >
            {archiveLoading ? 'Yuklanmoqda...' : '31k xom so‘z arxivini yuklash'}
          </button>
        )}
      </div>

      {selectedEntry && (
        <WordDialog titleId="word-detail-title" onDismiss={() => setSelectedEntry(null)}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-[0.2em] text-green-400">
                  {getCategoryMeta(selectedEntry.category)?.labelUz || selectedEntry.category}
                </div>
                <h2 id="word-detail-title" className="mt-1 text-2xl font-semibold">
                  {selectedEntry.uzbek}
                </h2>
                <div className="text-base text-white/70">{selectedEntry.latin}</div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="rounded-lg border border-white/15 px-3 py-1 text-sm text-white/70 hover:bg-white/10"
              >
                Yopish
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <span
                className={`rounded-full border px-3 py-1 text-xs ${
                  (STATUS_META[selectedEntry.recognitionStatus] || STATUS_META.dictionary).badgeClass
                }`}
              >
                {(STATUS_META[selectedEntry.recognitionStatus] || STATUS_META.dictionary).label}
              </span>
              {selectedEntry.partOfSpeech && (
                <span className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/70">
                  {selectedEntry.partOfSpeech}
                </span>
              )}
              <span className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/60">
                ID: {selectedEntry.id}
              </span>
            </div>

            <PracticeLinks word={selectedEntry} />

            <dl className="mt-5 space-y-3 text-sm">
              <div>
                <dt className="text-xs text-white/45">Inglizcha tarjima</dt>
                <dd className="text-white/90">
                  {selectedEntry.english || 'Ko‘rsatilmagan'}
                  {selectedEntry.uncertainTranslation && (
                    <span className="ml-2 text-xs text-amber-300">(Tarjima aniqlashtirilmoqda)</span>
                  )}
                </dd>
              </div>
              {selectedEntry.definition && (
                <div>
                  <dt className="text-xs text-white/45">Ta’rif</dt>
                  <dd className="text-white/80">{selectedEntry.definition}</dd>
                </div>
              )}
              {(selectedEntry.alternativeSpellings?.length || selectedEntry.synonyms?.length) && (
                <div>
                  <dt className="text-xs text-white/45">Muqobil yozilish / Sinonimlar</dt>
                  <dd className="text-white/80">
                    {[
                      ...(selectedEntry.alternativeSpellings || []),
                      ...(selectedEntry.synonyms || []),
                    ].join(', ')}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-white/45">Tanish holati va tekshiruv</dt>
                <dd className="text-white/75">
                  {(STATUS_META[selectedEntry.recognitionStatus] || STATUS_META.dictionary).description}{' '}
                  {selectedEntry.verified
                    ? 'Ishlab chiqarish bazaviy klassi sifatida tasdiqlangan.'
                    : 'Imo-ishora glossi va video/landmark ma’lumotlari hali tasdiqlanmagan.'}
                </dd>
              </div>
              {(selectedEntry.usageNotes || selectedEntry.notes) && (
                <div>
                  <dt className="text-xs text-white/45">Izoh</dt>
                  <dd className="text-white/70">
                    {selectedEntry.usageNotes || selectedEntry.notes}
                  </dd>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 pt-2 text-xs text-white/50">
                <div>
                  <span className="block text-white/35">Manba</span>
                  {selectedEntry.source}
                </div>
                <div>
                  <span className="block text-white/35">Model mosligi</span>
                  {selectedEntry.modelCompatibility?.modality || 'unassigned'}
                  {selectedEntry.modelCompatibility?.baselineClassIndex !== undefined &&
                    ` (#${selectedEntry.modelCompatibility.baselineClassIndex})`}
                </div>
              </div>
            </dl>

            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-white/10 pt-4">
              <Link
                to={`/expansion?concept=${encodeURIComponent(selectedEntry.id)}&tab=semantic_graph`}
                className="rounded-xl border border-green-400/45 bg-green-500/15 px-4 py-2 text-xs text-green-300 hover:bg-green-500/25"
              >
                Kengaytirish va semantik grafda ko‘rish ↗
              </Link>
            </div>
        </WordDialog>
      )}
    </section>
  );
}

export default DictionaryPage;
