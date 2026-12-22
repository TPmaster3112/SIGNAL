import { useMemo, useState } from 'react';
import { BASELINE_IDS } from '../services/uzslDatasetIntegrity';
import { BASELINE_CHECKPOINT_SHA256 } from '../services/uzslExpansionEngine';
import { readAndValidateJsonFile } from '../services/uzslJsonIo';
import {
  comparisonGroups, comparisonRows, validateComparison, type ModelComparison,
} from '../services/uzslComparison';

const titles = { base: 'Исходные', new: 'Новые', unknown: 'Контрольные' };
const formatter = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 });
const pct = (n: number | null) => n === null ? '—' : formatter.format(n);
const validate = (value: unknown) => validateComparison(value, BASELINE_IDS, BASELINE_CHECKPOINT_SHA256);
const models = ['legacy', 'expanded'] as const;
const names = { legacy: 'Исходная модель', expanded: 'Кандидат' };

export function ModelComparisonPanel() {
  const [report, setReport] = useState<ModelComparison>();
  const [group, setGroup] = useState<typeof comparisonGroups[number]>('base');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const all = useMemo(() => report ? comparisonRows(report) : [], [report]);
  const groupRows = all.filter(row => row.group === group);
  const term = query.toLowerCase().trim().replace(/[’‘ʻʼ]/g, "'").replace(/\s+/g, '_');
  const visible = groupRows.filter(row => row.id.includes(term))
    .sort((a, b) => a.expanded.correct / a.samples - b.expanded.correct / b.samples);
  const total = groupRows.reduce((n, row) => n + row.samples, 0);
  const bySigner = report?.bySigner[group];
  const controls = group === 'unknown';

  async function load(file: File) {
    setReport(undefined);
    setError('');
    setBusy(true);
    setQuery('');
    setGroup('base');
    try {
      const result = await readAndValidateJsonFile<ModelComparison>(file, validate);
      if (result.ok) setReport(result.data);
      else setError('Нужна сводка comparison-summary.json от команды training.compare_models.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-4 rounded-2xl border border-white/15 p-5 text-sm" lang="ru"
    aria-labelledby="comparison-heading">
    <h2 className="text-xl font-semibold" id="comparison-heading">Сравнение на отложенных записях</h2>
    <p className="max-w-3xl text-white/75">
      Откройте сводку по классам, полученную с параметром <code>--summary</code>. Полный отчёт
      содержит коды участников и должен храниться отдельно. Файл обрабатывается на устройстве.
    </p>
    <div className="flex flex-wrap items-center gap-3">
      <label className="min-w-0 max-w-full">Сводка · comparison-summary.json
        <input type="file" accept=".json" className="mt-2 block w-full" disabled={busy}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void load(file);
          }} />
      </label>
      {report && <button type="button" className="text-green-300 underline"
        onClick={() => setReport(undefined)}>Закрыть сравнение</button>}
    </div>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {report && <>
      <p className="text-white/70">Кандидат <code>{report.expandedCheckpointSha256.slice(0, 12)}</code>.
        Подлинность файла и решение о выпуске проверяются отдельно.</p>
      <div className="flex flex-wrap gap-2">
        {comparisonGroups.map(key => <button key={key} type="button" aria-pressed={group === key}
          onClick={() => { setGroup(key); setQuery(''); }}
          className={'rounded-full border px-3 py-2 ' + (group === key
            ? 'border-green-400/50 bg-green-500/15 text-green-300' : 'border-white/20')}>
          {titles[key]} · {all.filter(row => row.group === key).length}
        </button>)}
      </div>
      {!bySigner ? <p role="status">Для этой группы нет измерений.</p> : <>
        <p className="max-w-3xl text-white/80">
          {controls
            ? 'Для контрольных жестов считаем долю отказов. В ошибках перечислены незнакомые жесты, принятые за известные, и число таких ответов.'
            : 'Для знакомых жестов считаем совпадения первого ответа с разметкой до применения порогов. В ошибках видно, какие слова модель предложила вместо правильного.'}
        </p>
        <p className="text-amber-200">Пороги 0,75 для первого ответа и 0,15 для отрыва от второго
          используются только для анализа. Они не откалиброваны и не действуют на сервере.</p>
        <p>Участников в группе {bySigner.participants} · записей {total}</p>
        <div className="grid gap-3 md:grid-cols-2">
          {models.map(model => {
            const rates = bySigner[model];
            if (!rates) return null;
            const correct = groupRows.reduce((n, row) => n + (row[model]?.correct ?? 0), 0);
            const rejected = groupRows.reduce((n, row) => n + (row[model]?.rejected ?? 0), 0);
            return <article key={model} className="rounded-xl border border-white/15 p-4">
              <h3 className="font-semibold">{names[model]}</h3>
              <p className="my-2 text-lg">{controls ? 'Отклонено' : 'Верно'} {correct} / {total} · {pct(correct/total)}</p>
              <p className="text-white/75">Среднее по людям {pct(rates.mean)} · минимум {pct(rates.minimum)}</p>
              {!controls && <p className="text-white/75">Отказов по порогам {rejected} из {total}</p>}
            </article>;
          })}
        </div>
        <input className="input" aria-label="Поиск в сравнении" placeholder="ID класса" value={query}
          onChange={event => setQuery(event.target.value)} />
        <div className="overflow-auto max-h-96" tabIndex={0} role="region" aria-label="Ошибки по классам">
          <table className="w-full whitespace-nowrap text-left tabular-nums">
            <thead className="text-white/70"><tr>
              {['Класс', 'Людей', 'Модель', controls ? 'Отклонено' : 'Верно',
                ...(!controls ? ['Precision', 'Recall', 'F1', 'Отказов'] : []), 'Ошибки'].map(label =>
                <th key={label} scope="col" className="p-2">{label}</th>)}
            </tr></thead>
            <tbody>{visible.map(row => models.map(key => {
              const item = row[key];
              if (!item) return null;
              return <tr key={row.id + '-' + key} className="border-t border-white/10 align-top">
                <th scope="row" className="p-2">{row.id}</th>
                <td className="p-2">{row.participants}</td>
                <td className="p-2">{names[key]}</td>
                <td className="p-2">{item.correct} / {row.samples}</td>
                {!controls && [pct(item.precision), pct(item.recall), pct(item.f1), item.rejected].map((n,i) =>
                  <td key={i} className="p-2">{n}</td>)}
                <td className="p-2">{item.errors.length ? <details>
                  <summary className="cursor-pointer text-green-300">Вариантов {item.errors.length}</summary>
                  {item.errors.map(([id,count]) => <p key={id}>{id} · {count}</p>)}
                </details> : '—'}</td>
              </tr>;
            }))}</tbody>
          </table>
          {!visible.length && <p>Подходящих классов нет.</p>}
        </div>
        <p className="text-xs text-white/70">Поиск меняет только строки таблицы.
          {!controls && ' Precision и F1 учитывают ошибки со всех знакомых модели классов. В среднем по людям у каждого человека одинаковый вес.'}
          {bySigner.participants === 1 && ' В группе один человек. Переносить результат на других людей нельзя.'}</p>
      </>}
    </>}
  </section>;
}
