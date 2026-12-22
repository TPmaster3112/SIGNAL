import { useState } from 'react';
import { Link } from 'react-router-dom';
import pilot from '../data/uzslPilot.json';
import baseline from '../../uzsl-service/training/baseline_manifest.v1.json';
import { pilotManifest, type PilotDecision } from '../services/uzslPilot';
import { validateUzslClassManifest, type UzslClassManifest } from '../services/uzslLandmarkDataset';

export function UzslPilotReview() {
  const [reviewer, setReviewer] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState<Record<string, PilotDecision>>(() => Object.fromEntries(
    pilot.map(({ id, evaluationOnly }) => [id, { status: 'pending', evaluationOnly, description: '' }])
  ));
  const approved = Object.values(entries).filter(row => row.status === 'approved');
  const held = approved.filter(row => row.evaluationOnly).length;
  const change = (id: string, patch: Partial<PilotDecision>) => {
    setEntries(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
    setConfirmed(false);
    setError('');
  };

  function download(draft: boolean) {
    if (!draft && !confirmed) return;
    try {
      const manifest = pilotManifest(baseline as UzslClassManifest, pilot, entries, reviewer, draft);
      if (!draft) {
        const issues = validateUzslClassManifest(manifest, baseline.classes.map(c => c.id));
        if (issues.length) throw new Error(issues[0]);
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = draft ? 'signal-uzsl-pilot-pending.json' : 'signal-uzsl-classes-' + crypto.randomUUID() + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось создать файл.');
    }
  }
  return (
    <section className="rounded-2xl border border-green-400/25 bg-green-400/[0.035] p-5 space-y-4" aria-labelledby="pilot-title">
      <h2 className="font-semibold text-xl" id="pilot-title">Первый набор для проверки носителем UzSL</h2>
      <p className="text-sm text-white/75">
        Предлагаем 10 бытовых понятий и 2 контрольных. Нужно подтвердить жест, его значение и отличие от
        существующих классов. Контрольные жесты помогут измерить реакцию на незнакомые слова и останутся за пределами обучения.
      </p>
      <div className="flex flex-wrap gap-2">{pilot.map(item => (
        <span key={item.id} className="badge">{item.gloss}{entries[item.id].evaluationOnly ? ' · тест' : ''}</span>
      ))}</div>
      <div className="flex gap-4 items-center flex-wrap">
        <button className="btn btn-outline btn-sm" onClick={() => download(true)}>Скачать черновик для проверки</button>
        <Link className="text-green-300 text-sm underline" to="/uzsl-data">Открыть сбор записей</Link>
        <Link className="text-green-300 text-sm underline" to="/model-lab">Проверить охват записей</Link>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">Провести лингвистическую проверку</summary>
        <div className="mt-4 space-y-4">
          <p className="text-sm text-white/70">
            Раздел для специалиста по UzSL. Для каждого принятого понятия опишите положение рук, движение,
            мимику и местный вариант. Отклоните дубликаты или неоднозначные слова. Черновик остаётся
            непроверенным. Окончательный файл включает только принятые позиции и 50 исходных ID.
            Не вводите имён, контактов и других личных сведений.
          </p>
          <label className="block text-sm">Код проверяющего
            <input className="input block mt-2" maxLength={64} value={reviewer}
              onChange={event => { setReviewer(event.target.value); setConfirmed(false); }} />
          </label>
          {pilot.map(({id, gloss, uzbek}) => (
            <div key={id} className="grid sm:grid-cols-[1fr_auto] gap-3 border-t border-white/10 pt-4">
              <span>{gloss} · {uzbek}</span>
              <select className="input" aria-label={'Решение для ' + gloss} value={entries[id].status}
                onChange={event => change(id, {status:event.target.value as PilotDecision['status']})}>
                <option value="pending">Ожидает проверки</option>
                <option value="rejected">Исключить</option>
                <option value="approved">Жест проверен</option>
              </select>
              {entries[id].status === 'approved' && <>
                <textarea className="input" rows={2} maxLength={1500} aria-label={'Описание жеста ' + gloss}
                  placeholder="Опишите проверенный жест" value={entries[id].description}
                  onChange={event => change(id, {description:event.target.value})} />
                <label className="flex gap-2 items-center text-sm">
                  <input type="checkbox" checked={entries[id].evaluationOnly}
                    onChange={event => change(id, {evaluationOnly:event.target.checked})} /> Только контроль
                </label>
              </>}
            </div>
          ))}
          <p role="status" className="text-sm text-green-200">
            Для расширения выбрано {approved.length - held}, для контроля {held}. Проверка меток сама по себе не разрешает обучение.
          </p>
          <label className="flex gap-2 items-start text-sm">
            <input type="checkbox" className="mt-1" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
            Подтверждаю как специалист, что проверил выбранные жесты UzSL и их описания. Данные для обучения будут согласованы отдельно.
          </label>
          <button type="button" className="btn btn-accent" disabled={!confirmed || !reviewer || approved.length === held}
            onClick={() => download(false)}>Экспортировать проверенные классы</button>
        </div>
      </details>
      {error && <p role="alert" className="text-rose-300">{error}</p>}
    </section>
  );
}
