import { Link } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { UZSL_50_WORDS } from '../data/uzslVocabulary';

const categoryNames: Record<string, string> = {
  greetings: 'Приветствия',
  seasons: 'Времена года',
  common: 'Общие',
  adjectives: 'Прилагательные',
  clothing: 'Одежда',
  time: 'Время',
  places: 'Места',
  objects: 'Предметы',
  sports: 'Спорт',
  polite: 'Вежливость',
  technology: 'Технологии',
  communication: 'Общение',
  education: 'Образование',
  food: 'Еда',
  transport: 'Транспорт',
  arts: 'Искусство',
  verbs: 'Действия',
  animals: 'Животные',
  activities: 'Занятия',
  nature: 'Природа',
  hygiene: 'Гигиена',
};

export default function UzSLTrainingPage() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const categories = useMemo(
    () => [...new Set(UZSL_50_WORDS.map((word) => word.category))],
    []
  );

  const filtered = useMemo(() => {
    const q = query.toLocaleLowerCase('uz-UZ').trim();

    return UZSL_50_WORDS.filter((word) => {
      const matchesQuery =
        !q ||
        word.latin.toLocaleLowerCase('uz-UZ').includes(q) ||
        word.uzbek.toLocaleLowerCase('uz-UZ').includes(q) ||
        word.english.toLowerCase().includes(q);

      return matchesQuery &&
        (category === 'all' || word.category === category);
    });
  }, [query, category]);

  const selected = UZSL_50_WORDS.find((word) => word.id === selectedId);

  return (
    <section className="space-y-8">
      <header className="space-y-3">
        <div className="text-xs uppercase tracking-[0.3em] text-green-400">
          SIGNAL / UZSL ACADEMY
        </div>
        <h1 className="text-4xl font-semibold text-white md:text-6xl">
          Изучение <span className="text-green-400">UzSL</span>
        </h1>
        <div className="flex flex-wrap gap-4 text-green-300 underline underline-offset-4">
          <Link to="/uzsl-clip">Проверить целый жест с камеры →</Link>
          <Link to="/uzsl-research">Эксперимент · другая модель UzSL →</Link>
        </div>
        <p className="max-w-2xl text-white/55">
          Изучай 50 жестов, входящих в обученную модель узбекского
          жестового языка. Выбирай категорию и открывай карточки.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
          <div className="text-3xl font-semibold text-green-300">50</div>
          <div className="text-sm text-white/50">Жестов модели</div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
          <div className="text-3xl font-semibold text-white">
            {categories.length}
          </div>
          <div className="text-sm text-white/50">Категорий</div>
        </div>
        <div className="col-span-2 rounded-2xl border border-white/10 bg-white/[0.04] p-5 md:col-span-1">
          <div className="text-3xl font-semibold text-white">
            {filtered.length}
          </div>
          <div className="text-sm text-white/50">Найдено</div>
        </div>
      </div>

      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Найти жест..."
        className="w-full rounded-2xl border border-white/10 bg-white/[0.05] px-5 py-4 text-white outline-none focus:border-green-400/60"
      />

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setCategory('all')}
          className={`rounded-full border px-4 py-2 text-sm ${
            category === 'all'
              ? 'border-green-400/50 bg-green-500/15 text-green-300'
              : 'border-white/10 text-white/60'
          }`}
        >
          Все
        </button>
        {categories.map((item) => (
          <button
            key={item}
            onClick={() => setCategory(item)}
            className={`rounded-full border px-4 py-2 text-sm ${
              category === item
                ? 'border-green-400/50 bg-green-500/15 text-green-300'
                : 'border-white/10 text-white/60'
            }`}
          >
            {categoryNames[item] || item}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((word, index) => (
          <button
            key={word.id}
            onClick={() => setSelectedId(word.id)}
            className="group rounded-2xl border border-white/10 bg-white/[0.035] p-5 text-left transition hover:-translate-y-1 hover:border-green-400/40 hover:bg-green-500/[0.06]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs text-white/35">
                #{String(index + 1).padStart(2, '0')}
              </span>
              <span className="rounded-full bg-green-500/10 px-3 py-1 text-xs text-green-300">
                Обучен
              </span>
            </div>
            <div className="mt-5 text-2xl font-semibold text-white">
              {word.uzbek}
            </div>
            <div className="mt-1 text-sm text-white/55">{word.latin}</div>
            <div className="mt-4 text-xs text-white/40">
              {categoryNames[word.category] || word.category}
            </div>
            <div className="mt-5 text-sm text-green-300">
              Подробнее →
            </div>
          </button>
        ))}
      </div>

      {filtered.length === 0 && (
        <div className="rounded-2xl border border-white/10 p-10 text-center text-white/50">
          Жест не найден.
        </div>
      )}

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setSelectedId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="uzsl-detail-title"
            className="max-h-[90dvh] w-full max-w-lg overflow-auto rounded-3xl border border-white/10 bg-[#111815] p-7 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase tracking-widest text-green-400">
                UzSL / Обученная модель
              </span>
              <button
                onClick={() => setSelectedId(null)}
                className="rounded-full border border-white/10 px-3 py-1 text-white/60"
                aria-label="Закрыть"
              >
                ✕
              </button>
            </div>
            <h2
              id="uzsl-detail-title"
              className="mt-7 text-3xl font-semibold text-white"
            >
              {selected.uzbek}
            </h2>
            <p className="mt-2 text-lg text-white/65">{selected.latin}</p>
            <p className="mt-4 text-white/50">{selected.english}</p>
            <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="text-sm text-white/45">Категория</div>
              <div className="mt-1 text-white">
                {categoryNames[selected.category] || selected.category}
              </div>
              <div className="mt-4 text-sm text-white/45">Статус</div>
              <div className="mt-1 text-green-300">
                Есть в обученной модели распознавания
              </div>
            </div>
            <Link className="btn btn-accent mt-5" to={'/uzsl-clip?target=' + encodeURIComponent(selected.id)}>
              Проверить этот жест
            </Link>
            <p className="mt-5 text-xs leading-relaxed text-white/60">
              Демонстрация точного движения жеста пока не добавлена.
              Не используй текстовое описание как инструкцию по выполнению
              жеста без проверенного видео.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
