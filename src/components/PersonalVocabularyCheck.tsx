import { useEffect, useRef, useState } from 'react';
import type { Sign } from '../store/signStore';
import { buildSignTemplates, type RecognitionConfig, type VocabularyEvaluation } from '../services/recognition';
import { runPersonalJob } from '../services/personalWorker';

interface Props {
  active: boolean;
  signs: Sign[];
  uzsl: boolean;
  config: RecognitionConfig;
  openSign: (id: string) => void;
}

export function PersonalVocabularyCheck({active, signs, config, openSign, uzsl}: Props) {
  const [progress, setProgress] = useState<number|null>(null);
  const [report, setReport] = useState<VocabularyEvaluation>();
  const [notice, setNotice] = useState('');
  const task = useRef<AbortController|null>(null);

  useEffect(() => {
    setProgress(null);
    setNotice('');
    setReport(undefined);
    const stop = () => {
      task.current?.abort();
      task.current = null;
    };
    const hide = () => {
      if (!document.hidden || !task.current) return;
      stop();
      setNotice('Проверка остановлена. Данные не изменились.');
      setProgress(null);
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', hide);
    };
  }, [signs, config, active]);

  function cancel() {
    task.current?.abort();
    task.current = null;
    setProgress(null);
    setNotice('Проверка отменена. Данные не изменились.');
  }

  async function compare() {
    if (active || task.current) return;
    const controller = new AbortController();
    task.current = controller;
    setProgress(0);
    setReport(undefined);
    setNotice('');
    try {
      const templates = buildSignTemplates(signs.filter(s => s.samples.length >= 2));
      const result = await runPersonalJob({kind:'compare', templates, config}, controller.signal,
        n => { if (!controller.signal.aborted) setProgress(n); });
      if (!controller.signal.aborted) setReport(result);
    } catch {
      if (!controller.signal.aborted) setNotice('Проверка не завершилась. Повторите попытку на этом устройстве.');
    } finally {
      if (task.current === controller) {
        task.current = null;
        setProgress(null);
      }
    }
  }

  return <section className="space-y-3 border-t border-white/10 pt-4" aria-label="Проверка личного словаря">
    <h3 className="font-semibold">Какие жесты легко перепутать</h3>
    <p className="text-white/70">В каждом сравнении один пример временно исключается.
      Нужны два жеста с одинаковым числом рук и хотя бы два примера каждого. {uzsl ? 'Проверяются только личные жесты UzSL.' : 'Проверяются все языки личного словаря.'}</p>
    {progress === null
      ? <button type="button" className="btn btn-outline btn-sm" disabled={active || signs.filter(s => s.samples.length >= 2).length < 2}
          onClick={() => void compare()}>Сравнить сохранённые примеры</button>
      : <div className="flex flex-wrap items-center gap-3">
          <progress value={progress} max={100} aria-label="Ход сравнения" className="max-w-full accent-green-300" />
          <span>{progress}%</span>
          <button type="button" className="underline" onClick={cancel}>Отменить проверку</button>
        </div>}
    {notice && <p role="status" className="text-amber-200">{notice}</p>}
    {report && <div className="space-y-3">
      <div role="status">
        {report.testedSamples > 0 ? <>
          <strong className="text-green-300">Совпадения · {report.correctSamples} из {report.testedSamples} ({report.accuracyPercent}%)</strong>
          <p>Спорных {report.ambiguousSamples} · ошибок {report.wrongSamples} · без ответа {report.unknownSamples}</p>
          <p className="text-white/70">Учитываются только уверенные совпадения. Результат относится к этим примерам.
            Новые движения могут распознаваться иначе.</p>
        </> : <p className="text-amber-200">Нет двух жестов для сравнения с одинаковым числом рук.</p>}
        {report.unopposedSamples > 0 && <p>Без подходящей пары · {report.unopposedSamples} примеров. Они не входят в расчёт.</p>}
      </div>
      {report.testedSamples > 0 && <p>
        Если по очереди убрать каждый жест целиком, на {report.withoutClassMatches} из {report.testedSamples} попыток
        система уверенно выберет другой жест. Так можно проверить риск ложной подсказки на своих примерах.
      </p>}
      <div className="max-h-96 space-y-2 overflow-y-auto">
        {report.perSign.map(row => <div className="space-y-1 rounded-xl border border-white/10 p-3 break-words" key={row.signId}>
          <strong>{row.label} · {row.tested ? row.correct + ' из ' + row.tested : 'нет пары'}</strong>
          {row.reviewExamples.length > 0 && <p className="text-amber-200">Проверьте примеры № {row.reviewExamples.join(', ')}</p>}
          {row.confusions.map(item => <p key={item.signId}>Похожий жест «{item.label}» · {item.count}</p>)}
          {row.withoutClassConfusions.map(item =>
            <p key={item.signId} className="text-white/75">Без этого жеста выбрано «{item.label}» · {item.count}</p>)}
          <button type="button" className="text-green-300 underline" disabled={active}
            aria-label={'К примерам жеста ' + row.label} onClick={() => openSign(row.signId)}>К примерам</button>
        </div>)}
      </div>
    </div>}
  </section>;
}
