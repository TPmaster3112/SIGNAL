import { useState } from 'react';
import { Link } from 'react-router-dom';
import { coverageRows, validateCoverage, type Coverage } from '../services/uzslCollectionCoverage';
import { readAndValidateJsonFile } from '../services/uzslJsonIo';

export function UzslCoveragePanel() {
  const [report, setReport] = useState<Coverage>();
  const [query, setQuery] = useState('');
  const [missing, setMissing] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = report ? coverageRows(report, missing, query) : [];
  const totals = Object.values(report?.classes ?? {});
  async function load(file: File) {
    setBusy(true);
    setReport(undefined);
    setQuery('');
    setError('');
    try {
      const result = await readAndValidateJsonFile<Coverage>(file, validateCoverage);
      if (!result.ok) setError(result.errors[0]);
      else setReport(result.data);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-2xl border border-white/15 p-5 space-y-3" aria-labelledby="coverage-title">
      <h2 className="font-semibold text-xl" id="coverage-title">Каких записей не хватает</h2>
      <p className="text-sm text-white/70">
        Откройте локальный сводный отчёт coverage.json. Для каждого класса проверяем 15 примеров,
        3 участников и присутствие во всех трёх группах. Сводка не подтверждает согласие, качество или точность.
      </p>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="max-w-full">Сводка без координат и кодов участников
          <input type="file" accept=".json" className="mt-2 block w-full" disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void load(file);
            }} />
        </label>
        <Link className="text-green-300 underline" to="/collection-tasks">Проверить классы</Link>
        <Link className="text-green-300 underline" to="/uzsl-data">Сбор записей</Link>
      </div>
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      {report && <>
        <div className="flex flex-wrap gap-3 text-sm">
          <strong>Участников {report.participantCount}</strong>
          {report.history && <span>Прошлых версий {report.history.versions} · вернулись {report.history.returningParticipants}</span>}
          <span>Примеров {totals.reduce((n,row) => n + row.samples,0)}</span>
          <span>Классов с пробелами {coverageRows(report,true,'').length} из {totals.length}</span>
          <button type="button" className="underline" onClick={() => setReport(undefined)}>Закрыть отчёт</button>
        </div>
        {report.splitErrors.length > 0 && <p className="text-amber-200 text-sm">
          {report.participantCount < 3
            ? 'Для разделения на группы нужны как минимум три разных участника.'
            : 'Прежние группы закреплены за участниками. Чтобы заполнить пустые группы, нужны новые участники.'}
        </p>}
        <div className="flex flex-wrap gap-4 items-center text-sm">
          <input className="input" aria-label="Фильтр классов" placeholder="ID класса" value={query}
            onChange={e => setQuery(e.target.value)} />
          <label><input type="checkbox" checked={missing}
            onChange={e => setMissing(e.target.checked)} /> Только с пробелами</label>
        </div>
        <div className="overflow-auto max-h-96">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead><tr className="text-white/65">
              {['Класс','Примеры','Участники','Обучение','Проверка','Тест','Ещё нужно'].map(h =>
                <th key={h} className="p-2">{h}</th>)}
            </tr></thead>
            <tbody>{rows.map(([id,row]) =>
              <tr key={id} className="border-t border-white/10">
                <th scope="row" className="p-2">{id}{row.evaluationOnly && ' · контроль'}</th>
                {[row.samples, row.participants, ...(['train','validation','test'] as const).map(k =>
                  report.splitErrors.length ? '—' : row.bySplit[k])].map((n,i) => <td key={i} className="p-2">{n}</td>)}
                <td className="p-2">{[
                  row.samplesMissing ? 'примеров ' + row.samplesMissing : '',
                  row.participantsMissing ? 'участников ' + row.participantsMissing : '',
                  !report.splitErrors.length ? row.missingSplits.join(', ') : '',
                ].filter(Boolean).join(' · ') || '—'}</td>
              </tr>)}</tbody>
          </table>
          {!rows.length && <p className="text-sm my-3">По этим условиям классов нет.</p>}
        </div>
        <p className="text-xs text-white/65">Числа показывают распределение по участникам до фильтрации.
          Контрольные жесты используются только в итоговой тестовой группе.</p>
      </>}
    </section>
  );
}
