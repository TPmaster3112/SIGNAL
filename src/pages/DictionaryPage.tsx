import { useMemo, useState } from 'react';
import dictionaryWords from '../data/uzbek-dictionary.json';
import { UZSL_50_WORDS } from '../data/uzslVocabulary';

type Word = {
  id: string;
  uzbek: string;
  latin: string;
  english: string;
  category: string;
  recognitionStatus: string;
  source: string;
  verified: boolean;
};

const normalize = (value: string) =>
  value.toLocaleLowerCase('uz-UZ').replace(/[’‘`ʻʼ']/g, '').trim();

const modelKeys = new Set(
  UZSL_50_WORDS.flatMap(word => [
    normalize(word.latin),
    normalize(word.uzbek),
  ])
);

const words: Word[] = [
  ...UZSL_50_WORDS.map(word => ({
    ...word,
    recognitionStatus: 'trained',
  })),
  ...(dictionaryWords as Word[])
    .filter(word =>
      !modelKeys.has(normalize(word.latin)) &&
      !modelKeys.has(normalize(word.uzbek))
    ),
];

const PAGE_SIZE = 40;

export function DictionaryPage() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = normalize(query);
    return words.filter(word => {
      const matchesQuery =
        !q ||
        normalize(word.uzbek).includes(q) ||
        normalize(word.latin).includes(q) ||
        (word.english && normalize(word.english).includes(q));

      const matchesFilter =
        filter === 'all' ||
        (filter === 'trained' && word.recognitionStatus === 'trained') ||
        (filter === 'dictionary' && word.recognitionStatus === 'dictionary');

      return matchesQuery && matchesFilter;
    });
  }, [query, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleWords = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const changeQuery = (value: string) => {
    setQuery(value);
    setPage(1);
  };

  const changeFilter = (value: string) => {
    setFilter(value);
    setPage(1);
  };

  return (
    <section className="space-y-8">
      <header className="space-y-3">
        <div className="text-xs tracking-[0.3em] uppercase text-green-400">
          SIGNAL / UZSL DATABASE
        </div>
        <h1 className="text-4xl md:text-6xl font-semibold text-white">
          UzSL <span className="text-green-400">Lug‘at</span>
        </h1>
        <p className="max-w-2xl text-white/55">
          O‘zbek so‘zlari katalogi. So‘zning lug‘atda mavjudligi
          uning imo-ishora orqali tanilishini anglatmaydi.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
          <div className="text-3xl font-semibold text-white">
            {words.length.toLocaleString('uz-UZ')}
          </div>
          <div className="mt-1 text-sm text-white/45">Jami so‘zlar</div>
        </div>
        <div className="rounded-2xl border border-green-500/20 bg-green-500/[0.06] p-5">
          <div className="text-3xl font-semibold text-green-300">
            {UZSL_50_WORDS.length}
          </div>
          <div className="mt-1 text-sm text-white/45">Model klasslari</div>
        </div>
        <div className="col-span-2 rounded-2xl border border-white/10 bg-white/[0.04] p-5 md:col-span-1">
          <div className="text-3xl font-semibold text-white">
            {filtered.length.toLocaleString('uz-UZ')}
          </div>
          <div className="mt-1 text-sm text-white/45">Qidiruv natijalari</div>
        </div>
      </div>

      <div className="space-y-4">
        <input
          type="search"
          value={query}
          onChange={event => changeQuery(event.target.value)}
          placeholder="So‘z qidirish: кириллча ёки lotincha..."
          aria-label="Lug‘atdan so‘z qidirish"
          className="w-full rounded-2xl border border-white/10 bg-white/[0.05] px-5 py-4 text-white placeholder:text-white/35 outline-none focus:border-green-400/60"
        />

        <div className="flex flex-wrap gap-2">
          {[
            { value: 'all', label: 'Hammasi' },
            { value: 'trained', label: 'Modelda bor' },
            { value: 'dictionary', label: 'Faqat lug‘at' },
          ].map(option => (
            <button
              key={option.value}
              onClick={() => changeFilter(option.value)}
              className={`rounded-full border px-4 py-2 text-sm transition ${
                filter === option.value
                  ? 'border-green-400/50 bg-green-500/15 text-green-300'
                  : 'border-white/10 text-white/60 hover:bg-white/10'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {visibleWords.map(word => (
          <article
            key={word.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-4 transition hover:border-white/20"
          >
            <div className="min-w-0">
              <div className="text-lg font-medium text-white">
                {word.uzbek}
              </div>
              <div className="text-sm text-white/50">{word.latin}</div>
              {word.english && (
                <div className="mt-1 text-xs text-white/35">
                  {word.english}
                </div>
              )}
            </div>
            <span className={`shrink-0 rounded-full px-3 py-1 text-xs ${
              word.recognitionStatus === 'trained'
                ? 'bg-green-500/15 text-green-300'
                : 'bg-white/10 text-white/50'
            }`}>
              {word.recognitionStatus === 'trained'
                ? 'Modelda bor'
                : 'Lug‘at'}
            </span>
          </article>
        ))}

        {visibleWords.length === 0 && (
          <div className="rounded-2xl border border-white/10 p-10 text-center text-white/45">
            Bu so‘z topilmadi.
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-3">
        <button
          disabled={currentPage <= 1}
          onClick={() => setPage(p => Math.max(1, p - 1))}
          className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white disabled:opacity-30"
        >
          ← Oldingi
        </button>
        <span className="text-sm text-white/50">
          {currentPage} / {totalPages}
        </span>
        <button
          disabled={currentPage >= totalPages}
          onClick={() => setPage(p => Math.min(totalPages, p + 1))}
          className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white disabled:opacity-30"
        >
          Keyingi →
        </button>
      </div>

      <p className="text-xs leading-relaxed text-white/35">
        Lug‘at manbasi: kaharjan/uzb-dict-words (GPL-3.0).
        Lotin yozuvi avtomatik transliteratsiya qilingan va
        lingvistik tekshiruv talab qilishi mumkin.
        Lug‘atdagi so‘zlar model tomonidan avtomatik tanilmaydi.
      </p>
    </section>
  );
}

export default DictionaryPage;
