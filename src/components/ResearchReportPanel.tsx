import { useState } from 'react';
import { Link } from 'react-router-dom';
import researchSpec from '../data/uzslResearch.json';
import baselineSpec from '../data/uzslBaseline.json';
import { hashCanonicalObject } from '../services/uzslHash';
import { toUzbekSearchKey } from '../services/uzslLexicon';
import { readAndValidateJsonFile } from '../services/uzslJsonIo';
import { validateResearchReport, validateBaselineReport, type ResearchReport, type BaselineReport } from '../services/research/report';

const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 });
const show = (value: number | null) => value === null ? '—' : percent.format(value);
export function ResearchReportPanel({baseline = false}: {baseline?: boolean}) {
  const spec = baseline ? baselineSpec : researchSpec;
  const validate = (value: unknown) => (baseline ? validateBaselineReport : validateResearchReport)(
    value, spec, hashCanonicalObject(spec.labels));
  const [report, setReport] = useState<ResearchReport | BaselineReport>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const needle = toUzbekSearchKey(query);
  const rows = Object.entries(report?.perClass ?? {})
    .filter(([id, item]) => toUzbekSearchKey(id.replace(/_/g, ' ') + ' ' + (item.word ?? '')).includes(needle))
    .sort(([, a], [, b]) => (a.recall ?? -1) - (b.recall ?? -1));
  const load = async (file: File) => {
    setReport(undefined);
    setQuery('');
    setBusy(true);
    const value = await readAndValidateJsonFile<ResearchReport | BaselineReport>(file, validate);
    setError(value.ok ? '' : value.errors[0]);
    setReport(value.data);
    setBusy(false);
  };

  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-white/15 p-5 text-sm" lang="ru" aria-labelledby={baseline ? "baseline-results" : "research-results"}>
      <h2 id={baseline ? "baseline-results" : "research-results"} className="text-xl font-semibold">{baseline ? "Независимая проверка 50 базовых жестов" : "Проверка модели с 1 456 метками"}</h2>
      <p className="max-w-3xl text-white/70">
        Загрузите только сводку независимого испытания из {baseline ? 'training.evaluate_baseline' : 'training.evaluate_research'}. Файл остаётся на устройстве.
        Личный счёт, исходные записи и решения проверяющих сюда не загружайте.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <label className="min-w-0 max-w-full">Результаты · {baseline ? 'baseline-evaluation.json' : 'research-report.json'}
          <input type="file" className="mt-2 block w-full" accept=".json" disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void load(file);
            }} />
        </label>
        <Link className="text-green-300 underline" to={baseline ? "/uzsl-data?purpose=baseline-evaluation" : "/uzsl-data?purpose=research-evaluation"}>Записи только для проверки</Link>
        <Link className="text-green-300 underline" to={baseline ? "/uzsl-clip" : "/uzsl-research"}>{baseline ? "Проверить целый жест" : "Открыть эксперимент"}</Link>
      </div>
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      {report && <>
        {'knownAttempted' in report && <div className="rounded-xl border border-green-400/40 p-3">
          <h3 className="font-semibold">По всем записанным попыткам известных жестов, включая пропуски</h3>
          <p className="mt-2">Покрыто классов {report.coveredBaselineClasses} / {report.baselineClassCount} · Попыток {report.knownAttempted} · Без результата {report.knownUnusable}</p>
          <p>Первое место · {show(report.endToEndTopOneRate)} · В тройке · {show(report.endToEndTopThreeRate)}</p>
        </div>}
        <div className="flex flex-wrap gap-3">
          <strong>Участников {report.participants}</strong>
          <span>Проверено в каталоге {report.knownScored}</span>
          <span>Вне каталога {report.outsideCatalogScored}</span>
          <span>Без результата {report.unusable}</span>
          <button className="underline" type="button" onClick={() => setReport(undefined)}>Закрыть результаты</button>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-white/10 p-3">
            <h3 className="font-semibold">По пригодным примерам из каталога</h3>
            <p className="mt-2">Первое место · {show(report.topOneRate)} · В тройке · {show(report.topThreeRate)}</p>
          </div>
          <div className="rounded-xl border border-white/10 p-3">
            <h3 className="font-semibold">Среднее по участникам ({report.participantsWithScoredKnownSigns})</h3>
            <p className="mt-2">Первое место · {show(report.participantMeanTopOneRate)} · В тройке · {show(report.participantMeanTopThreeRate)}</p>
          </div>
        </div>
        <p className="text-amber-200">
          Автоматического отказа нет. Предложения для жестов вне каталога могут быть ошибочными.
          Данные относятся только к этой серии и не дают разрешения на выпуск или обучение.
        </p>
        <input className="input" type="search" aria-label={baseline ? "Фильтр базовых результатов" : "Фильтр результатов эксперимента"} placeholder="Класс или слово"
          value={query} onChange={event => setQuery(event.target.value)} />
        <div className="max-h-96 overflow-auto">
          <table className="w-full whitespace-nowrap text-left">
            <thead><tr className="text-white/70">{['Класс', 'Участники', 'Пригодно', '№ 1', 'Топ-3', 'Precision', 'Recall', 'F1', 'Первые ответы'].map(x =>
              <th className="p-2" scope="col" key={x}>{x}</th>)}</tr></thead>
            <tbody>{rows.map(([code, row]) => <tr key={code} className="border-t border-white/10">
              <th scope="row" className="p-2">{code} · {row.word ?? 'вне каталога'}</th>
              <td className="p-2">{row.participants}</td>
              <td className="p-2">{row.scored} / {row.attempted}</td>
              <td className="p-2">{row.hitsAtOne ?? '—'}</td>
              <td className="p-2">{row.hitsAtThree ?? '—'}</td>
              <td className="p-2">{show(row.precision)}</td><td className="p-2">{show(row.recall)}</td><td className="p-2">{show(row.f1)}</td>
              <td className="p-2 align-top">{row.firstChoices.length
                ? <details><summary className="cursor-pointer text-green-300">Вариантов {row.firstChoices.length}</summary>
                  {row.firstChoices.map(item => <p key={item.outputIndex}>{item.word} · {item.count}</p>)}</details> : '—'}</td>
            </tr>)}</tbody>
          </table>
          {!rows.length && <p>Нет соответствий.</p>}
        </div>
        <p className="text-xs text-white/70">
          Тире означает, что значение не рассчитано. Интерфейс сверяет структуру и числа, подлинность отчёта проверяют отдельно.
        </p>
      </>}
    </section>
  );
}
