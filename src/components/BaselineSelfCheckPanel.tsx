import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { importBaselineSelfCheckReport, mergeBaselineSelfChecks, type BaselineSelfCheck } from '../services/uzslBaselineSelfCheck';
import { uzslDisplayName } from '../services/uzslInference';

type Imports = { reports: BaselineSelfCheck[]; errors: string[] };
const initial: Imports = { reports: [], errors: [] };

export function BaselineSelfCheckPanel() {
  const [state, setState] = useState<Imports>(initial);
  const [loading, setLoading] = useState(false);
  const report = useMemo(() => mergeBaselineSelfChecks(state.reports), [state.reports]);

  async function importFiles(files: File[]) {
    if (!files.length || loading) return;
    setLoading(true);
    const values = await Promise.all(files.slice(0, 100).map(async file => {
      if (file.size > 262144) return { error: 'Файл отчёта больше 256 КБ.' };
      try {
        return { data: JSON.parse(await file.text()) as unknown };
      } catch {
        return { error: 'Не удалось прочитать JSON-отчёт.' };
      }
    }));
    setState(previous => {
      let reports = previous.reports;
      const errors: string[] = [];
      if (files.length > 100) errors.push('Обрабатываются первые 100 файлов.');
      for (const value of values) {
        if ('error' in value && value.error) { errors.push(value.error); continue; }
        try {
          reports = importBaselineSelfCheckReport(reports, value.data);
        } catch (error) {
          errors.push(error instanceof Error ? error.message : 'Не удалось проверить отчёт.');
        }
      }
      return { reports, errors };
    });
    setLoading(false);
  }

  const rows = [...report.classes].sort((a, b) =>
    (b.attempts - b.top1) - (a.attempts - a.top1));
  return <section className="card space-y-3" lang="ru" aria-label="Самопроверки базовой модели">
    <h2 className="text-xl font-semibold">Самопроверки базовой модели</h2>
    <p className="text-sm text-white/70">Соберите JSON-отчёты, которые добровольцы скачали после локальной серии.
      Здесь они суммируются на устройстве, без загрузки на сервер. Число отчётов не равно числу участников.
      Выбранные пользователем слова и качество выполнения жестов не проверены: это не независимая точность.</p>
    <Link className="text-sm text-green-300 underline" to="/uzsl-clip">Провести самопроверку →</Link>
    <label className="block text-sm">Импорт отчётов самопроверки
      <input className="input mt-1 w-full" type="file" accept=".json,application/json" multiple disabled={loading}
        onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value=''; void importFiles(files); }} />
    </label>
    {state.errors.length > 0 && <p role="alert" className="break-words text-sm text-amber-200">{state.errors.slice(0, 3).join(' · ')}{state.errors.length > 3 && ' · …'}</p>}
    <p className="text-sm" role="status">Отчётов: {state.reports.length} · попыток: {report.totals.attempts} · топ-1: {report.totals.top1} · топ-3: {report.totals.top3}</p>
    {rows.length > 0 && <>
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-left text-sm">
          <thead><tr>{['Слово', '№ 1 / все', 'Топ-3 / все', 'Ошибочные первые ответы'].map(x =>
            <th className="p-2" key={x} scope="col">{x}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr className="border-t border-white/10" key={row.classId}>
            <th scope="row" className="p-2 break-words">{uzslDisplayName(row.classId)}</th>
            <td className="p-2">{row.top1}/{row.attempts}</td>
            <td className="p-2">{row.top3}/{row.attempts}</td>
            <td className="p-2 break-words">{row.firstAnswers.filter(x => x.classId !== row.classId)
              .sort((a,b)=>b.count-a.count).slice(0,3).map(x=>`${uzslDisplayName(x.classId)} · ${x.count}`).join(', ') || '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <button disabled={loading} className="btn btn-outline btn-sm" onClick={() => setState(initial)}>Очистить импорт</button>
    </>}
    <p className="text-xs text-white/65">Одинаковые агрегаты не складываются повторно; несовместимые версии модели и неверные суммы отклоняются.
      Файлы остаются локальными. Нельзя использовать эти результаты как разрешение на обучение или выпуск.</p>
  </section>;
}
